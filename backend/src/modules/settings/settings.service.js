// src/modules/settings/settings.service.js

const prisma = require('../../config/database');
const { encrypt, decrypt } = require('../../utils/crypto');
const whatsappService = require('../../services/whatsapp.service');
const googleSheets = require('../../services/googleSheets.service');
const sheetsSyncService = require('../../services/sheetsSync.service');
const { isValidCode } = require('../../utils/currency');
const logger = require('../../utils/logger');

const META_GRAPH = 'https://graph.facebook.com/v21.0';

const getSettings = async (tenantId) => {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true, slug: true, name: true, plan: true, status: true,
      waPhoneId: true,
      waAccessToken: true,   // needed for mock detection (masked below)
      metaPixelId: true,
      metaAccessToken: true, // masked below
      metaAdAccountId: true,
      settings: true,
      createdAt: true,
    },
  });

  if (!tenant) return null;

  // Indicate mock mode without exposing the token
  const mock = whatsappService.isMockMode(tenant);

  return {
    ...tenant,
    waAccessToken:    undefined,   // never send raw token to frontend
    metaAccessToken:  undefined,   // never send raw token to frontend
    waTokenSaved:     !!tenant.waAccessToken,
    metaTokenSaved:   !!tenant.metaAccessToken,
    mockMode:         mock,
  };
};

const updateSettings = async (tenantId, data) => {
  const update = {};
  if (data.name !== undefined) update.name = data.name;

  // Merge incoming settings keys with existing — never blow away unrelated keys
  if (data.settings !== undefined) {
    const current = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    const incoming = { ...data.settings };

    // billingExempt lifts the AI-token cap. It is an operator decision
    // (migration / SQL), never something a tenant admin can grant or revoke
    // on their own account — drop it and keep whatever is stored.
    delete incoming.billingExempt;

    // agentBuilderEnabled is likewise operator-only (SUPERADMIN route, see
    // modules/agent-builder/agentBuilder.flag.js) and can never be set here.
    delete incoming.agentBuilderEnabled;

    // defaultCurrency reaches the Meta Conversions API, where a wrong code
    // silently misprices conversions rather than erroring. Reject it here
    // instead of letting it through as free-form text.
    if (incoming.defaultCurrency !== undefined) {
      const code = String(incoming.defaultCurrency).trim().toUpperCase();
      if (!isValidCode(code)) {
        throw Object.assign(
          new Error('defaultCurrency must be a three-letter ISO 4217 code, e.g. PKR'),
          { statusCode: 422, expose: true }
        );
      }
      incoming.defaultCurrency = code;
    }

    update.settings = { ...(current?.settings || {}), ...incoming };
  }

  return prisma.tenant.update({
    where: { id: tenantId },
    data: update,
    select: { id: true, name: true, settings: true, updatedAt: true },
  });
};

const updateWhatsApp = async (tenantId, { waPhoneId, waAccessToken, waAppSecret, waVerifyToken }) => {
  const data = {};
  if (waPhoneId)     data.waPhoneId     = waPhoneId;
  if (waAccessToken) data.waAccessToken = encrypt(waAccessToken);
  if (waAppSecret)   data.waAppSecret   = encrypt(waAppSecret);
  if (waVerifyToken) data.waVerifyToken = waVerifyToken;

  return prisma.tenant.update({
    where: { id: tenantId },
    data,
    select: { id: true, waPhoneId: true, updatedAt: true },
  });
};

const verifyWhatsApp = async (tenant) => {
  // Load full tenant with encrypted token from DB
  const fullTenant = await prisma.tenant.findUnique({
    where: { id: tenant.id },
    select: { id: true, waPhoneId: true, waAccessToken: true },
  });

  if (!fullTenant?.waPhoneId || !fullTenant?.waAccessToken) {
    return {
      ok: false,
      mockMode: true,
      error: 'No WhatsApp credentials saved — running in mock mode',
    };
  }

  const result = await whatsappService.verifyCredentials(fullTenant);
  logger.info({ tenantId: tenant.id, ok: result.ok }, 'WA credentials verified');
  return result;
};

const testWhatsApp = async (tenant, testPhone) => {
  try {
    const msgId = await whatsappService.sendText(
      tenant,
      testPhone,
      '✅ ASOS WhatsApp connection test successful! Your integration is working correctly.'
    );
    logger.info({ tenantId: tenant.id, testPhone, msgId }, 'WA test message sent');
    return { success: true, waMessageId: msgId };
  } catch (err) {
    throw Object.assign(new Error(`WhatsApp test failed: ${err.message}`), { statusCode: 400, expose: true });
  }
};

const updateMeta = async (tenantId, { metaPixelId, metaAccessToken, metaAdAccountId }) => {
  const data = {};
  if (metaPixelId)       data.metaPixelId       = metaPixelId;
  if (metaAccessToken)   data.metaAccessToken   = encrypt(metaAccessToken);
  if (metaAdAccountId !== undefined) data.metaAdAccountId = metaAdAccountId || null;

  return prisma.tenant.update({
    where: { id: tenantId },
    data,
    select: { id: true, metaPixelId: true, metaAdAccountId: true, updatedAt: true },
  });
};

// ── Verify Meta Ads credentials ────────────────────────────────
const verifyMetaAds = async (tenant) => {
  const fullTenant = await prisma.tenant.findUnique({
    where: { id: tenant.id },
    select: { metaAccessToken: true, metaAdAccountId: true },
  });

  if (!fullTenant?.metaAccessToken) {
    return { ok: false, error: 'No Meta access token saved — paste one below and save first' };
  }

  const token = decrypt(fullTenant.metaAccessToken);

  // Verify token by calling /me
  const meRes  = await fetch(`${META_GRAPH}/me?access_token=${token}`);
  const meData = await meRes.json();

  if (meData.error) {
    return { ok: false, error: meData.error.message, code: meData.error.code };
  }

  // Verify ad account if saved
  let adAccount = null;
  if (fullTenant.metaAdAccountId) {
    const acctId  = fullTenant.metaAdAccountId.startsWith('act_') ? fullTenant.metaAdAccountId : `act_${fullTenant.metaAdAccountId}`;
    const acctRes = await fetch(`${META_GRAPH}/${acctId}?fields=name,account_status,currency,amount_spent&access_token=${token}`);
    const acctData = await acctRes.json();
    if (!acctData.error) {
      adAccount = {
        id: acctData.id,
        name: acctData.name,
        status: acctData.account_status === 1 ? 'ACTIVE' : 'INACTIVE',
        currency: acctData.currency,
        amountSpent: acctData.amount_spent,
      };
    }
  }

  logger.info({ tenantId: tenant.id, userId: meData.id }, 'Meta Ads credentials verified');
  return { ok: true, userId: meData.id, userName: meData.name, adAccount };
};

// ── Fetch live campaigns as a connection test ──────────────────
const testMetaAds = async (tenant) => {
  const fullTenant = await prisma.tenant.findUnique({
    where: { id: tenant.id },
    select: { metaAccessToken: true, metaAdAccountId: true },
  });

  if (!fullTenant?.metaAccessToken) {
    throw Object.assign(new Error('No Meta access token saved'), { statusCode: 400, expose: true });
  }
  if (!fullTenant?.metaAdAccountId) {
    throw Object.assign(new Error('No Ad Account ID saved'), { statusCode: 400, expose: true });
  }

  const token   = decrypt(fullTenant.metaAccessToken);
  const acctId  = fullTenant.metaAdAccountId.startsWith('act_') ? fullTenant.metaAdAccountId : `act_${fullTenant.metaAdAccountId}`;

  const res  = await fetch(`${META_GRAPH}/${acctId}/campaigns?fields=name,status,effective_status,objective&limit=10&access_token=${token}`);
  const data = await res.json();

  if (data.error) {
    throw Object.assign(new Error(data.error.message), { statusCode: 400, expose: true });
  }

  return { campaigns: data.data || [], total: data.data?.length || 0 };
};

// ── Google Sheets lead mirror ──────────────────────────────────
//
// One shared service account writes to every tenant's sheet, so connecting is:
// tenant shares their Sheet with the service account address as Editor, then
// pastes the URL here. verifyAccess() proves the share worked before we save,
// which turns "nothing is syncing" into an error at connect time.

const getSheetsIntegration = async (tenantId) => {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  const cfg = sheetsSyncService.readConfig(tenant);

  return {
    configured: googleSheets.isConfigured(),
    serviceAccountEmail: googleSheets.serviceAccountEmail(),
    enabled: !!cfg.enabled,
    spreadsheetId: cfg.spreadsheetId || null,
    spreadsheetTitle: cfg.spreadsheetTitle || null,
    spreadsheetUrl: cfg.spreadsheetId
      ? `https://docs.google.com/spreadsheets/d/${cfg.spreadsheetId}/edit`
      : null,
    lastSyncAt: cfg.lastSyncAt || null,
    lastSyncedRows: cfg.lastSyncedRows ?? null,
    lastError: cfg.lastError || null,
  };
};

const connectSheets = async (tenantId, { sheetUrl }) => {
  if (!googleSheets.isConfigured()) {
    throw Object.assign(
      new Error('Google Sheets is not configured on this server yet'),
      { statusCode: 503, expose: true }
    );
  }

  const spreadsheetId = googleSheets.extractSpreadsheetId(sheetUrl);
  if (!spreadsheetId) {
    throw Object.assign(new Error('That does not look like a Google Sheet URL'),
      { statusCode: 422, expose: true });
  }

  let info;
  try {
    info = await googleSheets.verifyAccess(spreadsheetId);
  } catch (err) {
    const status = err.response?.status;
    // 403/404 here almost always means the share step was skipped — say so
    // rather than surfacing Google's opaque wording.
    if (status === 403 || status === 404) {
      throw Object.assign(
        new Error(`Cannot open that sheet. Share it with ${googleSheets.serviceAccountEmail()} as an Editor, then try again.`),
        { statusCode: 400, expose: true }
      );
    }
    throw Object.assign(new Error(err.response?.data?.error?.message || err.message),
      { statusCode: 400, expose: true });
  }

  await sheetsSyncService.writeConfig(tenantId, {
    enabled: true,
    spreadsheetId,
    spreadsheetTitle: info.title,
    lastError: null,
  });

  // First sync immediately so the user sees rows rather than an empty sheet.
  const result = await sheetsSyncService.syncTenant(tenantId);
  if (!result.ok && result.error) {
    throw Object.assign(new Error(result.error), { statusCode: 400, expose: true });
  }

  return { ...(await getSheetsIntegration(tenantId)), syncedRows: result.rows || 0 };
};

const disconnectSheets = async (tenantId) => {
  await sheetsSyncService.writeConfig(tenantId, { enabled: false });
  return getSheetsIntegration(tenantId);
};

const syncSheetsNow = async (tenantId) => {
  const result = await sheetsSyncService.syncTenant(tenantId);
  if (!result.ok) {
    throw Object.assign(new Error(result.error || result.reason || 'Sync failed'),
      { statusCode: 400, expose: true });
  }
  return { ...(await getSheetsIntegration(tenantId)), syncedRows: result.rows };
};

module.exports = {
  getSettings, updateSettings, updateWhatsApp, verifyWhatsApp, testWhatsApp,
  updateMeta, verifyMetaAds, testMetaAds,
  getSheetsIntegration, connectSheets, disconnectSheets, syncSheetsNow,
};
