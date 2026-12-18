/**
 * @lamalibre/lamaste/server — Server domain logic
 *
 * Server plugin lifecycle, tunnel/site workflows, mTLS management,
 * access control sync, provisioning orchestrator.
 *
 * Operates on /etc/lamalibre/lamaste/ directory.
 * All exports are pure functions — no Fastify dependency.
 */

// --- Plugins ---
export {
  ManifestSchema,
  PluginError,
  validateManifest,
  readPlugins,
  writePlugins,
  installPlugin,
  uninstallPlugin,
  enablePlugin,
  disablePlugin,
  getEnabledPlugins,
  getPluginCapabilities,
} from './plugins.js';
export type {
  PluginManifest,
  PluginEntry,
  PluginRegistry,
  PluginLogger,
  ExecFn as PluginExecFn,
  InstallPluginOptions,
  UninstallPluginOptions,
  TogglePluginOptions,
} from './plugins.js';

// --- mTLS ---
export {
  MtlsError,
  readCertExpiry,
  getMtlsCerts,
  getP12Path,
  loadAgentRegistry,
  saveAgentRegistry,
  getAgentP12Path,
  getValidCapabilities,
  filterLiveCapabilities,
  generateAgentCert,
  listAgentCerts,
  getAgentCapabilities,
  getAgentCapabilitiesLive,
  updateAgentCapabilities,
  getAgentAllowedSites,
  updateAgentAllowedSites,
  revokeAgentCert,
  revokePluginCapabilitiesFromAgents,
  stripPluginCapabilities,
} from './mtls.js';
export type {
  CertExpiry,
  MtlsCertInfo,
  AgentCertResult,
  AgentCertEntry,
  AgentRegistry,
  AgentCertListEntry,
  MtlsLogger,
  ExecFn as MtlsExecFn,
  AddToRevocationListFn,
  GenerateAgentCertOptions,
  RevokeAgentCertOptions,
} from './mtls.js';

// --- Tunnels ---
export { RESERVED_SUBDOMAINS } from '../constants.js';
export {
  TunnelError,
  derivePluginRoute,
  createTunnel,
  deleteTunnel,
  toggleTunnel,
  assignTunnel,
  reconfigureTunnel,
  updateTunnel,
  releaseAgentTunnels,
  bindUserSurface,
  unbindUserSurface,
  releaseUserSurfaceRoute,
  withTunnelLock,
  TUNNEL_MAX_BODY_MB,
  tunnelsCarriedBy,
  bindUnownedTunnels,
  isInternalTunnel,
  tunnelLabel,
  tunnelHost,
  vhostTunnelHost,
  assignInternalPluginPort,
} from './tunnels.js';
export type {
  TunnelType,
  TunnelHost,
  TunnelExposure,
  AccessMode,
  TunnelEntry,
  TunnelUserSurface,
  TunnelLogger,
  CertResult,
  NginxDeps,
  CertbotDeps,
  ChiselDeps,
  TunnelStateDeps,
  TunnelAgentDeps,
  UserSurfaceDeps,
  UserSurfaceVhostRoute,
  CreateTunnelOptions,
  DeleteTunnelOptions,
  ToggleTunnelOptions,
  AssignTunnelOptions,
  ReconfigureTunnelOptions,
  VhostOptions,
  BindUnownedResult,
  UpdateTunnelOptions,
  AuthorizeTunnel,
  ReleaseAgentTunnelsOptions,
  ReleaseAgentTunnelsResult,
  UserSurfaceBindingOptions,
  BindUserSurfaceOptions,
  UserSurfaceBindingResult,
  ReleaseUserSurfaceRouteOptions,
} from './tunnels.js';

// --- Sites ---
export {
  SiteError,
  createSite,
  deleteSite,
  hostnameHolder,
  resolveHostA,
  updateSite,
  verifyDns,
} from './sites.js';
export type {
  SiteType,
  SiteEntry,
  SiteOwner,
  SiteUserSurface,
  SiteLogger,
  CertResult as SiteCertResult,
  SiteNginxDeps,
  SiteCertbotDeps,
  SiteFilesDeps,
  SiteStateDeps,
  TunnelReadDeps,
  AutheliaDeps as SiteAutheliaDeps,
  HostnameHolder,
  CreateSiteOptions,
  CreateSiteResult,
  DeleteSiteOptions,
  UpdateSiteOptions,
  UpdateSiteResult,
  VerifyDnsOptions,
  VerifyDnsResult,
} from './sites.js';

// --- Files (static site filesystem helpers) ---
export {
  SITES_ROOT,
  ALLOWED_EXTENSIONS,
  validateFileExtension,
  validatePath,
  getSiteRoot,
  createSiteDirectory,
  removeSiteDirectory,
  listFiles,
  saveUploadedFile,
  UploadTooLargeError,
  deleteFile,
  getSiteSize,
} from './files.js';
export type { SiteListEntry } from './files.js';

// --- Certbot ---
export {
  issueCert,
  issueCoreCerts,
  issueAppCert,
  listCerts,
  renewCert,
  renewAll,
  setupAutoRenew,
  hasWildcardCert,
  issueTunnelCert,
  getCertPath,
  isCertValid,
  certNames,
  issueSiteCert,
  readLetsEncryptExpiry,
  CERTBOT_WRAPPER,
  CERT_INFO_WRAPPER,
} from './certbot.js';
export type {
  IssueSiteCertOptions,
  IssueCertResult,
  CertInfo,
  RenewCertOptions,
  TunnelCertResult,
  CertValidity,
  ExecFn as CertbotExecFn,
} from './certbot.js';

// --- Authelia ---
export {
  AUTHELIA_BIN,
  AUTHELIA_SERVICE,
  AUTHELIA_CONFIG_DIR,
  AUTHELIA_CONFIG,
  AUTHELIA_USERS,
  AUTHELIA_SECRETS,
  AUTHELIA_LOG_DIR,
  isAutheliaInstalled,
  writeAutheliaConfig,
  createUser as createAutheliaUser,
  readUsers as readAutheliaUsers,
  writeUsers as writeAutheliaUsers,
  readUsersRaw as readAutheliaUsersRaw,
  hashPassword as hashAutheliaPassword,
  startAuthelia,
  reloadAuthelia,
  autheliaReady,
  isAutheliaRunning,
  autheliaServiceState,
  AUTHELIA_STATE_TIMEOUT_MS,
  updateDomainAccess as updateAutheliaDomainAccess,
  updateAutheliaMail,
  applyAutheliaMail,
  autheliaMailMatches,
  renderAutheliaNotifier,
  relayResetUrls,
  AUTHELIA_CERTS_DIR,
  AUTHELIA_NOTIFICATIONS_FILE,
  AUTHELIA_MAIL_PASSWORD_FILE,
  MAIL_PASSWORD_TEMPLATE_SENTINEL,
  MAIL_SUBMISSION_SERVER_NAME,
  MAIL_SUBMISSION_USERNAME,
  mailPasswordTemplateLine,
  updateOidcProvider as updateAutheliaOidcProvider,
  isOidcIssuerKeyProvisioned as isAutheliaOidcIssuerKeyProvisioned,
  renderOidcClient,
  renderOidcClaimsPolicies,
  renderSessionCookies,
  renderGroupAccessControl,
  externalHostRegex,
  renderOidcClientPolicies,
  renderNativeClient,
  renderNativeClientLifespans,
  renderNativeClientPolicies,
  HOST_ACCESS_FACTOR,
  oidcClientPolicyName,
  ensureUsersFileWatched,
  usersFileWatched,
  autheliaWatchesUsersFile,
  OIDC_USER_LIFESPAN,
  buildOidcProviderSection,
  oidcIssuerKeyTemplateLine,
  sentinelizeAutheliaConfig,
  renderAutheliaConfigTemplate,
  AUTHELIA_OIDC_KEY,
  AUTHELIA_OIDC_KEY_ID,
  OIDC_KEY_TEMPLATE_SENTINEL,
  createUserFromInvitation,
  base32Encode,
  base32Decode,
  generateTotpSecret,
  writeTotpToDatabase,
  AUTHELIA_ASSET_PATH,
  AUTHELIA_ASSET_LOGO,
  AUTHELIA_THEME_DEFAULT,
  ensureAutheliaBrandingConfig,
  autheliaBrandingConfigured,
  ensureAutheliaAssets,
  ensureAutheliaBrandingBase,
} from './authelia.js';
export type {
  AutheliaMailSettings,
  AutheliaRewriteOptions,
  AutheliaAssetsOptions,
  AutheliaBrandingBaseOptions,
  AutheliaSecrets,
  AutheliaUser,
  UsersYamlEntry,
  UsersYamlFile,
  CreateInvitedUserOptions,
  ProtectedSiteRule,
  BcryptHashFn,
  ExecFn as AutheliaExecFn,
  AutheliaOidcClient,
  AutheliaNativeClient,
  OidcClientSecretDigests,
  OidcScopeDefinitions,
  OidcProviderOptions,
  DomainAccess,
  AutheliaDomain,
  AutheliaSessionCookie,
} from './authelia.js';

// --- Authelia's per-user storage (second factors, OIDC opaque identifiers) ---
export {
  purgeAutheliaSecondFactors,
  autheliaHoldsOpaqueIdentifier,
  verifyAutheliaTotp,
  TOTP_CODE_RE,
} from './authelia-user-storage.js';
export type { AutheliaTotpVerdict } from './authelia-user-storage.js';

// --- Whether Authelia has loaded users.yml (its log, through the root helper) ---
export {
  AUTHELIA_LOG_FILE,
  AUTHELIA_USERS_RELOADED_MESSAGE,
  AUTHELIA_USERS_RELOAD_FAILED_MESSAGE,
  AUTHELIA_USERS_RELOADED_LINE_RE,
  AUTHELIA_USERS_RELOAD_FAILED_LINE_RE,
  AUTHELIA_RELOAD_WAIT_MAX_MS,
  AUTHELIA_USERS_RELOAD_COOLDOWN_MS,
  classifyAutheliaLogLine,
  autheliaLogOffset,
  waitForAutheliaReload,
} from './authelia-reload.js';
export type { AutheliaReloadOutcome } from './authelia-reload.js';

// --- OIDC client secrets (confidential clients) ---
export {
  OIDC_CLIENTS_FILENAME,
  OIDC_SECRET_PBKDF2_ITERATIONS,
  adaptedBase64Encode,
  adaptedBase64Decode,
  encodePbkdf2Sha512Digest,
  verifyPbkdf2Sha512Digest,
  generateClientSecret,
  oidcClientsPath,
  listOidcClientSecrets,
  readOidcClientSecret,
  readOidcClientSecretDigests,
  oidcSecretDigestsComputed,
  reconcileOidcClientSecrets,
  rotateOidcClientSecret,
  clearOidcClientSecrets,
} from './oidc-clients.js';
export type {
  OidcClientSecretRecord,
  OidcClientsFile,
  OidcClientSecretMetadata,
  DesiredOidcClientSecret,
  OidcClientSecretsReconciliation,
} from './oidc-clients.js';

// --- Storage (S3-compatible server registry + credential encryption) ---
export {
  StorageError,
  encryptCredential,
  decryptCredential,
  registerStorageServer,
  removeStorageServer,
  listStorageServers,
  bindPluginStorage,
  unbindPluginStorage,
  listBindings,
  getBinding,
  getPluginStorageConfig,
} from './storage.js';
export type {
  StorageServerRegistration,
  StorageServerPublic,
  PluginStorageBinding,
  PluginStorageBindingWithServer,
  PluginStorageConfig,
} from './storage.js';

// --- Chisel (tunnel server lifecycle) ---
export {
  CHISEL_BIN,
  CHISEL_SERVICE,
  getInstalledChiselVersion,
  ensureChiselKey,
  startChisel,
  reloadChisel,
  stopChisel,
  isChiselRunning,
  isChiselFailed,
  getChiselStatus,
} from './chisel.js';
export type {
  ServiceActiveStatus as ChiselServiceActiveStatus,
  ServiceStatus as ChiselServiceStatus,
  ExecFn as ChiselExecFn,
} from './chisel.js';

// --- Chisel args (client argument builder) ---
export { buildChiselArgs } from './chisel-args.js';
export type { ChiselTunnel } from './chisel-args.js';

// --- Chisel users (authfile credential management) ---
export {
  addChiselCredential,
  removeChiselCredential,
  rotateChiselCredential,
  getChiselCredential,
  getChiselCredentialIssuedAt,
  reloadChiselAuth,
  authfileRevokes,
  CHISEL_AUTHFILE_GROUP,
  migrateChiselCredentialsIfNeeded,
  loadChiselCredentials,
  syncChiselAuthfile,
  chiselGrants,
  grantedTunnelsFor,
  withheldTunnels,
  renderAuthfile as renderChiselAuthfile,
} from './chisel-users.js';
export type {
  ChiselCredential,
  ChiselCredentialStore,
  ChiselPaths,
  ChiselCredentialResult,
  RemoveCredentialResult,
  AuthfileChange as ChiselAuthfileChange,
  MigrationResult as ChiselMigrationResult,
  AgentRegistrySnapshot as ChiselAgentRegistrySnapshot,
  ChiselLogger,
  ChiselGrantTunnel,
  LoadGrantTunnels,
} from './chisel-users.js';

// --- User plugin access ---
export {
  UserAccessError,
  createGrant,
  listGrants,
  listGrantsForUser,
  revokeGrant,
  removeGrantsForUser,
  consumeGrant,
  createOTP,
  validateAndConsumeOTP,
} from './user-access.js';
export type {
  UserAccessLogger,
  UserAccessGrant,
  OtpToken,
  UserAccessState,
  CreateGrantOptions,
  CreatedGrant,
} from './user-access.js';

// --- Plugin hosting (agent-hosted plugins with an agent half) ---
export {
  PLUGIN_HOSTINGS_FILENAME,
  PluginHostingError,
  pluginHostingsPath,
  readPluginHostings,
  getPluginHosting,
  createPluginHosting,
  removePluginHosting,
  rotatePluginHostingSecret,
  acknowledgePluginHostingSecret,
  updatePluginHostingHealth,
  setPluginHostingPhase,
  setPluginHostingAgentHalf,
  pluginHostingPhase,
  pluginHostingOwner,
  PLUGIN_HOSTING_PHASES,
  signingSecretFor,
  pluginHostingView,
  agentPluginConfigFor,
  agentPluginAssignments,
} from './plugin-hosting.js';
export type {
  PluginHostingSecret,
  PluginHostingAgentHalf,
  PluginHostingHealthState,
  PluginHostingHealth,
  PluginHostingPhase,
  PluginHostingRecord,
  PluginHostingStore,
  PluginHostingView,
  AgentPluginConfig,
  AgentPluginAssignment,
  CreatePluginHostingInput,
} from './plugin-hosting.js';

// --- Agent forwarder (the panel's /api/<route>/* for hosted plugins, and
// /api/<route>/app/* — the user surface of a plugin that declares identity).
// Its Fastify plugins (agentForwarderPlugin, createHookedForwarder,
// forwardToAgentHalf, userSurfacePlugin and their options) are
// @lamalibre/lamaste/server/fastify: Fastify is an optional peer dependency. ---
export {
  AGENT_HALF_ADMIN_PREFIX,
  AGENT_FORWARD_DEFAULTS,
  buildRequestHookPlan,
  forwardedRequestHeaders,
  forwardedResponseHeaders,
  isServiceWorkerRequest,
  callerLabel,
  userSurfaceErrorText,
  userSurfaceResponseHeaders,
  applyUserSurfaceResponseHeaders,
  USER_SURFACE_RESPONSE_HEADERS,
} from './forward-core.js';
export type {
  AgentForwardTarget,
  AgentForwardRefusal,
  AgentForwardResolution,
  AgentForwardTimeouts,
  AgentForwarderLogger,
  AdminSurfaceCaller,
  ForwardedCaller,
  ForwardOutcome,
  MatchedRequestHook,
  RequestHookPlan,
  RequestHookRuntime,
  RequestHookRun,
} from './forward-core.js';
export {
  agentHalfPath,
  isAgentHalfHooksPath,
  isAgentHalfReservedPath,
  isCodeFetch,
  isSameOriginFetch,
  userSurfaceHalfPath,
  USER_SURFACE_MAX_RESPONSE_MS,
} from './agent-half-paths.js';
export type {
  OpenUserSurfaceResponse,
  UserCallerResolution,
  UserSurfaceRelayVerification,
} from './agent-half-paths.js';

// --- Peers: the relay's peer channels and gateway (design: slice 8) ---
export {
  PEER_ATTACH_TIMEOUT_MS,
  PEER_CHANNEL_MAX_SESSION_MEMORY_MB,
  attachPeerChannel,
  createPeerChannelServer,
  createPeerChannelManager,
} from './peer-channel.js';
export type {
  PeerChannel,
  PeerChannelServer,
  PeerChannelManager,
  PeerChannelManagerOptions,
  PeerChannelStatus,
  PeerChannelTarget,
  PeerAttachFailure,
  PeerAttachResult,
} from './peer-channel.js';
export { createPeerGateway } from './peer-gateway.js';
export type {
  PeerGatewayOptions,
  PeerGatewayEdge,
  PeerGatewaySubscription,
  PeerProviderResolution,
  PeerDelegationResolution,
  PeerCallDenial,
} from './peer-gateway.js';
export { forwardRequest } from './forward-core.js';
export type { ForwardRequest, ForwardResponse, ForwardSurface } from './forward-core.js';

// --- Health monitor for hosted plugins ---
export {
  PLUGIN_HEALTH_DEFAULTS,
  AGENT_HALF_HEALTH_PATH,
  probePluginHosting,
  applyProbe,
  startPluginHealthMonitor,
} from './plugin-health.js';
export type {
  PluginProbeResult,
  PluginProbeTarget,
  PluginProbeOptions,
  PluginHealthTracker,
  MonitoredHosting,
  PluginHealthMonitorOptions,
  PluginHealthMonitor,
} from './plugin-health.js';

// --- Agent-panel vhost authorization (relay assertions for lamaste-agentd) ---
export { authorizeAgentPanelRequest, findAgentPanelTunnel } from './agent-panel-authz.js';
export type { AgentPanelAuthzRequest, AgentPanelAuthzDecision } from './agent-panel-authz.js';

// --- Branding ---
export * from '../branding.js';

// --- Provisioning ---
export { TASK_DEFINITIONS, provisionServer } from './provisioning.js';
export type {
  TaskStatus,
  TaskDefinition,
  TaskState,
  ProvisioningProgress,
  ProvisioningResult,
  ProvisioningState,
  ProvisioningLogger,
  ChiselProvDeps,
  AutoeliaProvDeps,
  CertbotProvDeps,
  NginxProvDeps,
  InvitePageDeps,
  ConfigDeps,
  HealthCheckDeps,
  ProvisionServerOptions,
} from './provisioning.js';

// The isolated npm userconfig the panel's own npm calls use — see npm-userconfig.ts
export { NPM_USERCONFIG_ENV, npmNerfDart, npmRegistryStatus } from '../npm-userconfig.js';

// Registry credential brokering (Feria) — see registry-credential.ts
export {
  REGISTRY_CREDENTIAL_FILENAME,
  FERIA_GROUP_PREFIX,
  AGENT_REGISTRY_TOKEN_LIFETIME,
  LAMASTE_SERVER_OIDC_CLIENT_ID,
  LAMASTE_REGISTRY_OIDC_SCOPE,
  LAMASTE_REGISTRY_OIDC_SCOPES,
  AUTHELIA_LOCAL_TOKEN_ENDPOINT,
  TOKEN_REFRESH_MARGIN_MS,
  RegistryAuthSchema,
  RegistryCredentialConfigSchema,
  RegistryCredentialError,
  RegistryServiceTokenCache,
  AgentTokenBroker,
  registryCredentialPath,
  migrateRegistryCredentialConfig,
  readRegistryCredentialConfig,
  writeRegistryCredentialConfig,
  clearRegistryCredentialConfig,
  summariseRegistryCredential,
  registryAudience,
  autheliaIssuer,
  registryIssuer,
  registryIssuerDomain,
  lamasteServerOidcClient,
  requestClientCredentialsToken,
  loginToRegistry,
  obtainRegistryServiceToken,
  verifyRegistryCredential,
  brokerAgentRegistryToken,
  fetchRegistryHostedScopes,
  revokeRegistryTokensForOwner,
  lostFeriaGroups,
  withRegistryUserconfig,
} from './registry-credential.js';
export type {
  RegistryUserconfigLogger,
  RegistryUserconfigOptions,
  RegistryAuth,
  RegistryCredentialConfig,
  RegistryCredentialSummary,
  AgentRegistryCredential,
  RegistryServiceToken,
  OidcBrokerDeps,
  RegistryServiceTokenDeps,
  ClientCredentialsRequest,
  RegistryCallDeps,
  AgentTokenBrokerOptions,
  AgentTokenAcquisition,
} from './registry-credential.js';

// Lifecycle hooks: the relay hook runner client and decision validation
export {
  HOOK_RUNNER_SOCKET_DIR,
  HOOK_CALL_GRACE_MS,
  hookRunnerSocketPath,
  callRelayHook,
} from './hook-client.js';
export type { RelayHookCall, RelayHookOutcome, RelayHookFailureKind } from './hook-client.js';
export {
  HOOK_JSON_BODY_MAX_BYTES,
  HOOK_OUTPUT_MAX_BYTES,
  METHOD_URL_OVERRIDE_HEADERS,
  isHookEditableHeader,
  validateHookDecision,
  decisionEffects,
} from './hook-decisions.js';
export type { ValidatedDecision } from './hook-decisions.js';
export {
  DEFAULT_TARBALL_LIMITS,
  TarballEntryError,
  readTarballFiles,
  readTarballTree,
} from './tarball.js';
// --- Web trees (a plugin's web surface: from a staged tarball, from disk) ---
export { webTreeManifestOfDirectory, webTreeManifestOfTarball } from './web-tree.js';
export {
  WEB_TREES_ROOT,
  readWebTreeStore,
  removeWebTreeStore,
  stageWebTree,
  switchWebTree,
  webTreeStoreDir,
} from './web-tree-store.js';
export type { WebTreeStoreState } from './web-tree-store.js';
export type { TarballLimits } from './tarball.js';
export { callAgentHalfHook } from '../agent-hook-call.js';
export type {
  AgentHookCallFailure,
  AgentHookCallOptions,
  AgentHookCallResult,
} from '../agent-hook-call.js';
export { callAgentHalf } from '../agent-half-call.js';
export type {
  AgentHalfCallFailure,
  AgentHalfCallMethod,
  AgentHalfCallOptions,
  AgentHalfCallResult,
} from '../agent-half-call.js';

// --- Base domains side by side: the Public Suffix List (multi-domain relay) ---
export { assertDomainRegistrable, registrableDomain } from './domain-registrable.js';

// --- Per-domain branding of the auth pages: the rendered directories ---
export {
  AUTHELIA_LOCAL_URL,
  AUTHELIA_LOCALES_MAX_LANGUAGES,
  AUTHELIA_LOCALES_MAX_NAMESPACES,
  AUTHELIA_LOCALE_FILE_MAX_BYTES,
  AUTH_BRANDING_RENDERS_DIR,
  authBrandingDir,
  parseAutheliaLocalesList,
  fetchAutheliaLocales,
  authPagesDigest,
  renderAuthBranding,
  readRenderedBrand,
  renderedBrandSha256,
  removeAuthBranding,
  listRenderedBrands,
  sha256Hex,
} from './auth-branding-store.js';
export type {
  AutheliaLocaleFile,
  AutheliaLocales,
  FetchAutheliaLocalesOptions,
  AuthBrandingRenderInput,
  AuthBrandingRendering,
} from './auth-branding-store.js';
export {
  INVITE_PAGE_DEFAULT_ACCENT,
  INVITE_PAGE_DEFAULT_ACCENT_LIGHT,
  INVITE_PAGE_HEADERS,
  INVITE_PAGE_LOGO_PATH,
  INVITE_PAGE_SCRIPT,
  renderInvitePage,
} from './invite-page.js';
export type { InviteBrand } from './invite-page.js';
// The inviter's page of delegated invitations, and what the two pages share
export {
  INVITATIONS_PAGE_HEADERS,
  INVITATIONS_PAGE_SCRIPT,
  renderInvitationsPage,
} from './invitations-page.js';
export {
  AUTH_PAGE_BRAND_CSS_PATH,
  AUTH_PAGE_MESSAGES_ID,
  AUTH_PAGE_STYLE,
  cspHashSource,
} from './auth-pages.js';
// The "not available" page of a plugin's site (page-language-design.md §2)
export {
  UNAVAILABLE_PAGE_STOCK_DIR,
  UNAVAILABLE_PAGE_STYLE,
  UNAVAILABLE_PAGE_STYLE_HASH,
  renderUnavailablePage,
  unavailablePageHeaders,
  unavailablePageLogoUrl,
  unavailablePageBrandHeader,
} from './unavailable-page.js';
// The page at a native client's redirect path (native-apps-design.md D6)
export { nativeRedirectPageHeaders, renderNativeRedirectPage } from './native-redirect-page.js';
export type { UnavailablePageBrand } from './unavailable-page.js';

// npm's @lamalibre:registry, read and resolved — see npm-registry-config.ts
export {
  readConfiguredLamalibreRegistry,
  resolveLamalibreRegistry,
  lamalibreRegistryNpmEnv,
  lamalibreRegistryNpmArg,
} from '../npm-registry-config.js';
export type { LamalibreRegistryOptions } from '../npm-registry-config.js';
// A person's own account pages and the mail consent's result (mail-design.md §3.3, §6)
export {
  RESET_PAGE_SCRIPT,
  RESET_PAGE_HEADERS,
  ACCOUNT_PASSWORD_PAGE_SCRIPT,
  ACCOUNT_PASSWORD_PAGE_HEADERS,
  renderResetPage,
  renderAccountPasswordPage,
} from './account-pages.js';
export { authPageStaticHeaders } from './auth-pages.js';
// Mail: a transport's own CA bundle (node:crypto), what the mails say and the consent's page
export { MailCaPemError, parseMailCaPem } from './mail.js';
export {
  MAIL_CONSENT_FAILURES,
  renderInvitationMail,
  renderPasswordResetMail,
  renderPasswordChangedMail,
  renderTestMail,
  renderMailConsentPage,
} from './mail-content.js';
export type { MailBrand, RenderedMail, MailConsentFailure } from './mail-content.js';
