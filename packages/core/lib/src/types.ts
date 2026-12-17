/**
 * Shared TypeScript interfaces for the Lamaste ecosystem.
 *
 * These types are consumed by lamaste-server-ui, lamaste-agent-ui,
 * desktop, and backend packages alike.
 */

import type { BrandFieldError, BrandFields, RenderedBrand } from './auth-branding.js';
import type { PluginHosting, PluginMode } from './constants.js';
import type { MembershipKind } from './domains.js';
import type {
  MailGoogleStartRequest,
  MailSendResult,
  MailSenderRequest,
  MailTransportPatchRequest,
  MailTransportView,
  SmtpTransportRequest,
} from './mail.js';
import type { PageLanguage } from './page-messages.js';
import type { HostEligibility } from './host-eligibility.js';
import type { AudienceChange, NormalizedIdentityBlock } from './identity.js';
import type {
  InvitationAdminView,
  InvitationListFilter,
  InvitationPolicyInput,
  InvitationPolicyView,
} from './invitations.js';
import type { NativeAssociations, NativeClientKind, NativeGrantEndReason } from './native-apps.js';
import type { SettingsField, SettingsValue } from './plugin-settings.js';
import type { AgentBlock } from './schemas.js';

// ---------------------------------------------------------------------------
// Plugin manifest
// ---------------------------------------------------------------------------

export interface PluginPanelPage {
  readonly path: string;
  readonly title: string;
  readonly icon?: string;
  readonly description?: string;
}

/** Flat (single-page) panel declaration. */
export interface PluginPanelFlat {
  readonly label?: string;
  readonly icon?: string;
  readonly route?: string;
}

/** Multi-page panel declaration. */
export interface PluginPanelMulti {
  readonly pages: readonly PluginPanelPage[];
  readonly apiPrefix?: string;
}

export type PluginPanel = PluginPanelFlat | PluginPanelMulti;

export interface PluginConfigEntry {
  readonly type: 'string' | 'number' | 'boolean';
  readonly default?: string | number | boolean;
  readonly description?: string;
  readonly enum?: readonly (string | number)[];
}

export interface PluginManifest {
  readonly name: string;
  readonly displayName?: string;
  readonly version: string;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly packages: {
    readonly server?: string;
    readonly agent?: string;
  };
  readonly panel: PluginPanel;
  readonly config: Readonly<Record<string, PluginConfigEntry>>;
  readonly modes: readonly PluginMode[];
  readonly hosting: PluginHosting;
  /** The agent half of an agent-hosted plugin; absent for identity-only and server plugins. */
  readonly agent?: AgentBlock;
}

// ---------------------------------------------------------------------------
// Plugin registry entry
// ---------------------------------------------------------------------------

export type PluginStatus = 'enabled' | 'disabled';

export interface PluginRegistryEntry {
  readonly name: string;
  readonly displayName?: string;
  readonly packageName: string;
  readonly version: string;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly packages: {
    readonly server?: string;
    readonly agent?: string;
  };
  readonly panel: PluginPanel;
  readonly config: Readonly<Record<string, PluginConfigEntry>>;
  readonly modes: readonly PluginMode[];
  /** Absent in entries written before 4.2 — those are server plugins. */
  readonly hosting?: PluginHosting;
  /** The agent half of an agent-hosted plugin (4.3); absent otherwise. */
  readonly agent?: AgentBlock;
  status: PluginStatus;
  readonly installedAt: string;
  enabledAt?: string;
  updatedAt?: string;
}

export interface PluginRegistry {
  plugins: PluginRegistryEntry[];
}

/**
 * What an agent keeps of an agent half Lamaste removed without purge (an
 * unhost, an uninstall, a rolled-back install): its data directory and its
 * account, recorded on the relay by the name of the plugin it belonged to —
 * so it can be purged, or its record forgotten, after the plugin is gone.
 */
export interface RetainedAgentData {
  readonly agentLabel: string;
  readonly route: string;
  /** The plugin it belonged to — possibly no longer installed. */
  readonly plugin: string;
  /** The agent package whose data it is. */
  readonly package: string;
  /** Since when the agent keeps it. */
  readonly since: string;
  /** The operation that removed the agent half, when one did. */
  readonly operation: string | null;
  /** What a purge deletes on the agent: the data directory… */
  readonly dataDir: string;
  /** …the key directory, if the agent half had one (`APPHOST_PATHS.keysDir`)… */
  readonly keysDir: string;
  /** …and the account (user and group) the agent half ran as. */
  readonly serviceUser: string;
}

// ---------------------------------------------------------------------------
// Users, the user directory and plugin audiences (4.5, slice 6)
// ---------------------------------------------------------------------------

/**
 * What a users change could not complete beside the change itself (a
 * session epoch, registry tokens, Gatekeeper's cleanup, an erasure): a
 * sentence, or the step and what went wrong. The change itself is done.
 */
export type AdminWarning = string | { readonly step: string; readonly message: string };

/** A user as `GET /api/users` lists them: Authelia's record with the directory's id. */
export interface AdminUser {
  readonly username: string;
  readonly displayname: string;
  readonly email: string;
  readonly groups: readonly string[];
  /** Authelia's `disabled: true` — the user cannot sign in. */
  readonly disabled: boolean;
  /** The directory's id (UUID v4); null until the directory has seen the user (within a minute). */
  readonly userId: string | null;
  readonly status: 'active' | 'disabled';
  /**
   * The user's domain memberships, each with its kind; empty until the
   * directory has seen them. An external member of any domain holds no
   * Authelia groups.
   */
  readonly domains: readonly DomainMembership[];
  /**
   * Whether `email` can receive mail (mail-design.md §4): not under
   * `.local`, `.invalid`, `.test` or `.example`. A user without one cannot
   * reset their own password.
   */
  readonly emailDeliverable: boolean;
}

/**
 * A membership of a domain: a `member` reaches what the domain's members
 * reach; an `external` member reaches only what names them (restricted
 * hosts that grant them, sites that list them, OIDC clients granted to them).
 */
export interface DomainMembership {
  readonly name: string;
  readonly kind: MembershipKind;
}

/** A membership as a request names it: a domain name (a `member`), or the name with its kind. */
export type DomainMembershipInput = string | DomainMembership;

/** A grant on a user-facing OIDC client (a Gatekeeper grant, `resourceType` `oidc-client`). */
export interface OidcClientGrantView {
  readonly grantId: string;
  readonly principalType: 'user' | 'group';
  /** A username, or a Lamaste (Gatekeeper) group's name. */
  readonly principalId: string;
  readonly createdAt: string;
}

/** A Gatekeeper grant on the site of a plugin's web surface, as its view lists it. */
export interface SiteGrantView {
  readonly grantId: string;
  readonly principalType: 'user' | 'group';
  /** A username, or a Lamaste (Gatekeeper) group's name. */
  readonly principalId: string;
  readonly createdAt: string;
}

/** An OIDC client a plugin declares, as `GET /api/plugins/:name/oidc-clients` lists it. */
export interface PluginOidcClientView {
  readonly id: string;
  readonly name: string | null;
  readonly confidential: boolean;
  /** Signs users in (device code, authorization code) — a grant can name it. */
  readonly userFacing: boolean;
  /** A user-facing client's grants; null when Gatekeeper could not be read. Absent for a service client. */
  readonly grants?: readonly OidcClientGrantView[] | null;
  readonly grantTypes: readonly string[];
  readonly scopes: readonly string[];
  readonly audience: readonly string[];
  readonly accessTokenClaims: readonly string[];
  /** Days a user's consent is remembered; null when every sign-in asks. */
  readonly rememberConsentDays: number | null;
  readonly enabled: boolean;
  readonly secretCreatedAt: string | null;
  readonly secretRotatedAt: string | null;
}

/** A base domain of the relay, as `GET /api/domains` lists it. */
export interface DomainView {
  readonly name: string;
  /** The panel's domain — `panel.`, `tunnel.`, agent panels; never removed. */
  readonly primary: boolean;
  /** `pending`: added, its sign-in not yet served; `active`: `auth.<name>` issued, members admitted. */
  readonly status: 'pending' | 'active';
  readonly createdAt: string;
  readonly activatedAt: string | null;
  /** How many users are members of kind `member` (disabled ones too). */
  readonly members: number;
  /** How many users are external members (disabled ones too). */
  readonly externalMembers: number;
  readonly usedBy: DomainUsage;
  /**
   * The language every page on the domain speaks — Lamaste's pages,
   * Authelia's and Gatekeeper's; null: not set (English pages, the sign-in
   * following the browser, as before 4.10).
   */
  readonly language: PageLanguage | null;
  /** Its sign-in pages' rendering (a brand or a language), or null when it has neither. */
  readonly rendering: DomainRenderingView | null;
}

/** A domain's rendering as `GET /api/domains` reports it. */
export interface DomainRenderingView {
  /** What is served now, or null when nothing is rendered yet. */
  readonly rendered: RenderedBrand | null;
  /** Whether what is served is made from the current brand, language, Authelia and pages. */
  readonly current: boolean;
  /** Whether the last attempt failed (the panel retries every minute). */
  readonly renderFailing: boolean;
  /** Whether the domain's auth vhost waits for a retry. */
  readonly vhostPending: boolean;
}

/** The running Authelia and the release this Lamaste pins; `running` null when it cannot be read. */
export interface AutheliaVersionsView {
  readonly running: string | null;
  readonly pinned: string;
}

/** What keeps a domain from being removed. */
export interface DomainUsage {
  /** Tunnel hostnames under it. */
  readonly tunnels: readonly string[];
  /** Sites with a hostname or an alias under it. */
  readonly sites: readonly string[];
  /** Plugins that belong to it. */
  readonly plugins: readonly string[];
  /** Whether the registry credential's issuer is this domain's. */
  readonly registry: boolean;
}

/** A member of a domain. */
export interface DomainMemberView {
  readonly userId: string;
  readonly username: string | null;
  readonly status: 'active' | 'disabled' | 'removed';
  readonly kind: MembershipKind;
  readonly addedAt: string;
  readonly addedBy: string;
}

/**
 * The DNS records a domain needs, as the panel checks them: `ok` once every
 * required one (its sign-in, `auth.<domain>`) points at the relay.
 */
export interface DomainDnsCheck {
  readonly ok: boolean;
  /** The relay's address every record must point at. */
  readonly expectedIp: string;
  readonly records: ReadonlyArray<DomainDnsRecord>;
}

/** One record a domain needs at its DNS host, and what it resolves to now. */
export interface DomainDnsRecord {
  readonly type: 'A';
  /** `auth.<domain>`, or `*.<domain>` (checked through a probe name). */
  readonly name: string;
  readonly value: string;
  /** False for the wildcard: one A record per hostname does as well. */
  readonly required: boolean;
  readonly purpose: string;
  readonly resolvedIps: readonly string[];
  readonly ok: boolean;
}

/** A brand's logo or favicon as the API shows it: its digest and what its header says, never the bytes. */
export interface DomainBrandingAssetView {
  readonly sha256: string;
  readonly bytes: number;
  readonly format?: 'png' | 'ico';
  readonly width?: number;
  readonly height?: number;
}

/**
 * A domain's brand on its auth pages, as `GET /api/domains/:name/branding`
 * shows it (`packages/core/docs/auth-branding-design.md`): the fields,
 * the assets without their bytes, the revision, and what is rendered for
 * nginx (`rendered`, null while nothing is; `renderedCurrent` when the
 * rendering is this revision from the pinned Authelia release).
 */
export interface DomainBrandingView extends BrandFields {
  readonly domain: string;
  readonly logo: DomainBrandingAssetView | null;
  readonly favicon: DomainBrandingAssetView | null;
  readonly revision: number;
  readonly updatedAt: string;
  readonly rendered: RenderedBrand | null;
  readonly renderedCurrent: boolean;
}

/**
 * The fields `PUT /api/domains/:name/branding` takes: `name` required, the
 * rest optional (absent or null clears; `theme` defaults to `light`), and
 * `ifRevision` to refuse a change over one not seen (409 `revision_mismatch`).
 */
export interface DomainBrandingInput {
  name: string;
  tagline?: string | null;
  theme?: BrandFields['theme'];
  accent?: string | null;
  supportEmail?: string | null;
  supportUrl?: string | null;
  ifRevision?: number;
}

/** What a brand change answers: the brand, and a warning when it was saved but not rendered. */
export interface DomainBrandingChange {
  readonly branding: DomainBrandingView;
  readonly created?: boolean;
  readonly changed: boolean;
  readonly warnings?: readonly AdminWarning[];
}

/** A refused brand: `errors` by field name, never a value (400 `invalid_branding`). */
export type DomainBrandingFieldError = BrandFieldError;

/**
 * `GET /api/domains/:name/branding/preview`: the stylesheet and the title
 * and footer the sign-in shows — in the domain's language when it has one,
 * else in English.
 */
export interface DomainBrandingPreview {
  readonly locale: PageLanguage;
  readonly css: string;
  readonly title: string;
  readonly footer: string;
  readonly theme: BrandFields['theme'];
  readonly logo: boolean;
  readonly favicon: boolean;
}

/**
 * A user as the directory keeps them — removed and erased users too. A
 * removed user keeps the username, name and address they last had until
 * erased; an erased one keeps the id alone.
 */
export interface DirectoryUserView {
  readonly userId: string;
  /** Null once erased. */
  readonly username: string | null;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly status: 'active' | 'disabled' | 'removed';
  /** `deleted`: through Lamaste; `deleted-outside`: gone from users.yml without it. */
  readonly removedReason: 'deleted' | 'deleted-outside' | null;
  readonly removedAt: string | null;
  readonly erasedAt: string | null;
  /**
   * When Gatekeeper dropped the grants and group memberships under the
   * username — null on a removed user while that cleanup is pending.
   */
  readonly principalClearedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Who erased the user, and when. */
  readonly erasure: { readonly requestedAt: string; readonly requestedBy: string } | null;
  /**
   * The plugins that have not acknowledged the user's erasure yet — their
   * hosting's agent half, or an agent that retains their data.
   */
  readonly pendingErasures: readonly string[];
  /**
   * Among {@link pendingErasures}, the plugins the feed does not reach now
   * (uninstalled, or no longer declaring identity) whose data an agent
   * keeps: the erasure reaches that data when the plugin comes back, or
   * goes with it when the data is purged.
   */
  readonly pendingErasuresInactive: readonly string[];
}

/** Why users cannot reach an agent-hosted plugin's `/app` yet; null when they can. */
export type IdentityReadinessReason =
  | 'not_installed'
  | 'no_identity'
  | 'not_approved'
  | 'not_hosted'
  | 'not_answered';

/**
 * An agent-hosted plugin's settings as the panel shows them
 * (`GET /api/plugins/:name/settings`): each non-secret field's effective
 * value, each secret only as set or not — never its value. `source` says
 * whether they were read from the agent half now (`live`), from the
 * relay's cache (`cache`) or never (`none`).
 */
export interface PluginSettingsView {
  readonly schemaVersion: number;
  readonly fields: SettingsField[];
  readonly values: Record<string, SettingsValue | { set: true; setAt: string } | { set: false }>;
  readonly configured: boolean;
  readonly missing: string[];
  readonly revision: number | null;
  readonly source: 'live' | 'cache' | 'none';
  readonly syncedAt: string | null;
  readonly hosting: {
    readonly agentLabel: string;
    readonly phase: string;
    readonly state: string;
    readonly reason: string | null;
    readonly since: string | null;
    readonly agentLastSeenAt: string | null;
  } | null;
}

/** Why a plugin's web surface is not served (its site answers 503). */
export type WebSurfaceNotServedReason =
  | 'not_installed'
  | 'no_identity'
  | 'no_web_surface'
  | 'not_owner'
  | 'not_approved'
  | 'not_hosted'
  | 'tree_not_current';

/**
 * A plugin's web surface (4.6): what its installed version declares
 * (`userSurface.web`), the site it owns, whether that site serves the shell
 * and the API (and why not), the trees the relay holds — the approved one,
 * the one it serves and the one before — the tunnel still bound as its
 * user surface (which it can be moved from), and, while it owns no site,
 * the subdomain Lamaste offers.
 */
export interface PluginWebSurfaceView {
  readonly declared: {
    readonly defaultSubdomain: string;
    readonly accessMode: 'authenticated' | 'restricted';
    readonly root: string;
  } | null;
  readonly site: {
    readonly id: string;
    readonly name: string;
    readonly fqdn: string;
    readonly accessMode: 'authenticated' | 'restricted' | null;
    /** The server package the site was created for; a site naming none is served to no plugin. */
    readonly ownerPackage: string | null;
    /**
     * The Gatekeeper `site` grants on it — made with
     * {@link AdminClient.createGatekeeperGrant} (`resourceType: 'site'`,
     * `resourceId`: the site's id). A restricted surface (a missing access
     * mode reads as one) admits only the members of the plugin's audience
     * one names, directly or through a Lamaste group. Null when Gatekeeper
     * could not be read.
     */
    readonly grants: readonly SiteGrantView[] | null;
    /**
     * The active members of the plugin's audience no grant admits — always
     * empty on an authenticated surface. Null when Gatekeeper could not be
     * read.
     */
    readonly membersWithoutGrant:
      | readonly { readonly userId: string; readonly username: string }[]
      | null;
    /**
     * Other plugins' routes joined to the site (an application host): each
     * served there, or answered 503 by nginx, and why.
     */
    readonly joined?: readonly WebSurfaceJoinedRoute[];
  } | null;
  readonly served: boolean;
  readonly reason: WebSurfaceNotServedReason | null;
  readonly tree: {
    readonly approved: string | null;
    readonly current: string | null;
    readonly previous: string | null;
  };
  readonly boundTunnel: {
    readonly id: string;
    readonly fqdn: string | null;
    /** A disabled one blocks creating a site too: unbind it, or enable it and move it. */
    readonly enabled: boolean;
    readonly routes: readonly string[];
  } | null;
  readonly offer: {
    readonly subdomain: string;
    readonly accessMode: 'authenticated' | 'restricted';
    readonly available: boolean;
  } | null;
}

/**
 * What the panel knows about an agent-hosted plugin's users: the identity
 * block its installed version declares, whether users can reach it, the
 * feed to its agent half, its audience in numbers and the erasures its half
 * has not acknowledged.
 */
export interface PluginIdentityView {
  /** The installed version's identity block, normalized; null: it declares none. */
  readonly declared: NormalizedIdentityBlock | null;
  readonly readiness: {
    readonly ready: boolean;
    readonly declared: boolean;
    readonly approved: boolean;
    readonly hostingActive: boolean;
    readonly version: string | null;
    /** The version whose agent half last answered the feed's protocol 1. */
    readonly readyVersion: string | null;
    readonly reason: IdentityReadinessReason | null;
  };
  /** Null for a plugin that declares no identity. */
  readonly sync: {
    readonly directoryId: string;
    /** The directory the agent half follows, as it last answered. */
    readonly halfDirectoryId: string | null;
    /** The seq the agent half has applied up to, as it last answered. */
    readonly cursor: number | null;
    /** The highest seq of the plugin's audience. */
    readonly head: number;
    /** How many audience rows the agent half has not applied. */
    readonly behind: number;
    readonly readyVersion: string | null;
    readonly lastSyncAt: string | null;
    readonly lastReconcileAt: string | null;
    /** What the last daily reconcile found out of step (non-zero: a feed bug, audited). */
    readonly lastMismatches: number | null;
    /** Why the last sync did not finish, or was not tried. */
    readonly lastError: string | null;
  } | null;
  readonly audience: {
    readonly active: number;
    readonly disabled: number;
    readonly removed: number;
    readonly erased: number;
  } | null;
  /** User ids whose erasure the agent half has not acknowledged. */
  readonly pendingErasures: readonly string[];
  readonly approval: {
    readonly approved: boolean;
    readonly state: 'not-required' | 'approved' | 'pending';
  };
}

/** `Omit` applied to each member of a union. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An audience change as the panel stores it — the feed's change without its `seq`. */
export type StoredAudienceChange = DistributiveOmit<AudienceChange, 'seq'>;

/** One row of a plugin's audience: a member, or a user who left it (a tombstone). */
export interface PluginAudienceRow {
  readonly userId: string;
  readonly seq: number;
  readonly version: number;
  readonly updatedAt: string;
  /** Null when the stored row is not a change the panel can read. */
  readonly change: StoredAudienceChange | null;
}

/**
 * An entitlement: a Gatekeeper grant giving a user or a Lamaste group
 * roles on an agent-hosted plugin.
 */
export interface PluginEntitlement {
  readonly grantId: string;
  readonly principalType: 'user' | 'group';
  /** A username or a Lamaste group name. */
  readonly principalId: string;
  /** The directory id of a user principal (null for a group, or a user the directory lacks). */
  readonly userId: string | null;
  readonly roles: readonly string[];
  /** Roles the grant carries that the installed version no longer declares (they count for nothing). */
  readonly unknownRoles: readonly string[];
  readonly createdAt: string;
}

/** The principal of an entitlement. */
export interface EntitlementPrincipal {
  readonly principalType: 'user' | 'group';
  readonly principalId: string;
}

/** The outcome of one sync of a plugin's audience to its agent half. */
export interface IdentitySyncResult {
  readonly status: 'synced' | 'up-to-date' | 'skipped' | 'failed';
  /** Why it was skipped. */
  readonly reason?: string;
  /** Why it failed (or was skipped). */
  readonly error?: string;
  /** Where the agent half is now. */
  readonly cursor?: number;
  /** Whether everything was sent from 0. */
  readonly replay?: boolean;
  /** What a reconcile found out of step. */
  readonly mismatches?: number;
}

/**
 * How a route bound to a tunnel as a plugin's user surface is served: its
 * host carries the route's locations only while the plugin's installed,
 * approved version declares identity.
 */
export interface UserSurfaceRouteStatus {
  readonly route: string;
  readonly served: boolean;
  /**
   * Why not, null when served: no installed plugin holds the route, its
   * installed version declares no identity or waits for approval, or the
   * tunnel is not carried by the agent hosting the plugin (moved, revoked,
   * or the plugin hosted elsewhere or not at all).
   */
  readonly reason:
    | 'not_installed'
    | 'no_identity'
    | 'not_approved'
    | 'not_hosting_agent'
    | 'cross_agent_unconfirmed'
    | null;
}

// ---------------------------------------------------------------------------
// Native apps (native-apps-design.md)
// ---------------------------------------------------------------------------

/**
 * A native client of an application host, as the panel shows it: its kind
 * and settings, its host resolved (`fqdn`, `domain`, null when the host
 * entry is gone or lies under no active domain), whether Authelia serves it
 * and why not, the audience and redirect URIs it is rendered with, and the
 * routes its host binds and serves.
 */
export interface NativeClientView {
  readonly clientId: string;
  /** `mobile` (claimed paths on the host) or `desktop` (loopback paths on the device). */
  readonly kind: NativeClientKind;
  readonly hostKind: 'site' | 'tunnel';
  readonly hostId: string;
  readonly name: string;
  /** A mobile client's redirect paths on the host; empty for a desktop client. */
  readonly redirectPaths: readonly string[];
  /** A desktop client's loopback paths (`http://127.0.0.1<path>`); empty for a mobile client. */
  readonly loopbackPaths: readonly string[];
  readonly accessTokenMinutes: number;
  readonly idleDays: number;
  readonly absoluteDays: number;
  readonly associations: NativeAssociations;
  readonly enabled: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly fqdn: string | null;
  readonly domain: string | null;
  readonly served: boolean;
  /**
   * Why it is not served: `disabled`, `host_missing`, `host_public`,
   * `host_disabled`, `domain_inactive` or `host_guard_pending` (its tunnel
   * host's installed vhost would pass the app's bearer token to the
   * backend: its rewrite has not taken effect).
   */
  readonly reason?:
    | 'disabled'
    | 'host_missing'
    | 'host_public'
    | 'host_disabled'
    | 'domain_inactive'
    | 'host_guard_pending';
  /** `https://<fqdn>` — the audience of every access token it gets. */
  readonly audience: string | null;
  readonly redirectUris: readonly string[];
  readonly accessMode: 'authenticated' | 'restricted' | null;
  readonly routes: readonly string[];
  readonly servedRoutes: readonly string[];
}

interface NativeClientCreateCommon {
  readonly slug: string;
  readonly hostKind: 'site' | 'tunnel';
  readonly hostId: string;
  readonly name: string;
  readonly accessTokenMinutes?: number;
  readonly idleDays?: number;
  readonly absoluteDays?: number;
  readonly enabled?: boolean;
}

/**
 * What creates a native client (core `NativeClientCreateSchema`): a mobile
 * client (`kind` may be left out) with its redirect paths on the host and
 * its app association setting, or a desktop client with its loopback paths.
 */
export type NativeClientCreateRequest = NativeClientCreateCommon &
  (
    | {
        readonly kind?: 'mobile';
        readonly redirectPaths: readonly string[];
        readonly associations?: NativeAssociations;
      }
    | { readonly kind: 'desktop'; readonly loopbackPaths: readonly string[] }
  );

/**
 * A change to a native client (core `NativeClientUpdateSchema`); `enabled`
 * enables or disables it. Its kind never changes; `redirectPaths` and
 * `associations` fit a mobile client, `loopbackPaths` a desktop client.
 */
export interface NativeClientUpdateRequest {
  readonly name?: string;
  readonly redirectPaths?: readonly string[];
  readonly loopbackPaths?: readonly string[];
  readonly accessTokenMinutes?: number;
  readonly idleDays?: number;
  readonly absoluteDays?: number;
  readonly associations?: NativeAssociations;
  readonly enabled?: boolean;
}

/** One person's sign-in on one device with one native client. */
export interface NativeGrantView {
  readonly grantId: string;
  readonly clientId: string;
  readonly userId: string;
  readonly username: string | null;
  readonly deviceName: string | null;
  readonly userAgent: string | null;
  readonly createdAt: string;
  readonly lastUsedAt: string;
  /** When it ends unless used again or ended earlier: the sooner of idle and absolute. */
  readonly expiresAt: string | null;
  readonly status: 'live' | 'ended';
  readonly endedAt: string | null;
  readonly endedReason: NativeGrantEndReason | null;
}

/** A route joined to a plugin's site, and whether it is served there. */
export interface WebSurfaceJoinedRoute {
  readonly route: string;
  readonly served: boolean;
  readonly reason:
    | 'site_not_served'
    | 'not_installed'
    | 'no_identity'
    | 'not_approved'
    | 'not_hosted'
    | null;
}

// ---------------------------------------------------------------------------
// AdminClient interface
// ---------------------------------------------------------------------------

/** How a plugin or its hosting is removed (`uninstallPlugin`, `clearPluginHosting`). */
export interface PluginRemovalOptions {
  /** Let failing pre-teardown hooks pass. */
  readonly force?: boolean;
  /** Delete the data directory and service account of the agent half Lamaste installed. */
  readonly purge?: boolean;
  /** Remove a plugin other plugins' effective peer edges consume (their calls and events stop). */
  readonly breakPeers?: boolean;
}

/** A shelf's scope graph as the relay takes it: the shelf manifest's `scopes` block. */
export type PeerShelfScopes = Readonly<
  Record<string, { readonly provider: string; readonly consumers: readonly string[] }>
>;

/** One edge of an applied shelf: effective, or pending with the reason. */
export interface PeerShelfEdge {
  readonly scope: string;
  readonly provider: string;
  readonly consumer: string;
  readonly state: 'effective' | 'pending';
  readonly reason?: string;
  readonly grantedSeq: number;
}

/** `GET /api/peers`. */
export interface PeersView {
  readonly shelves: readonly {
    readonly shelfId: string;
    readonly appliedAt: string;
    readonly appliedBy: string;
    readonly edges: readonly PeerShelfEdge[];
  }[];
  readonly plugins: readonly {
    readonly name: string;
    readonly route: string;
    readonly approved: boolean;
    readonly provides: Readonly<Record<string, unknown>>;
    readonly consumes: Readonly<Record<string, unknown>>;
  }[];
  readonly edges: readonly {
    readonly consumer: string;
    readonly scope: string;
    readonly provider: string;
    readonly major: number;
    readonly required: boolean;
    readonly events: readonly string[];
    readonly epoch?: string;
  }[];
  /** Each consumer's peer channel. */
  readonly channels: Readonly<
    Record<
      string,
      {
        readonly state: 'attached' | 'attaching' | 'backoff' | 'detached';
        readonly since: number;
        readonly lastError: string | null;
      }
    >
  >;
  /** Each agent half's answer to the peers protocol, for its installed version. */
  readonly readiness: Readonly<
    Record<
      string,
      {
        readonly version: string;
        readonly consumer: boolean;
        readonly inbox: boolean;
        readonly answeredAt: string;
      }
    >
  >;
}

/**
 * AdminClient — the data layer abstraction for the admin panel.
 *
 * Each host (web panel, desktop app) provides its own implementation:
 * - Web panel: uses apiFetch() with browser mTLS
 * - Desktop app: uses Tauri invoke() -> Rust -> curl + P12
 */
/** The relay's trusted publisher scopes (`GET /api/settings/trusted-scopes`). */
export interface TrustedScopesView {
  /** Always trusted, never listed: `@lamalibre`. */
  readonly builtIn: string;
  /** The scopes an administrator added. */
  readonly additional: readonly string[];
  /** `builtIn`, then `additional`. */
  readonly effective: readonly string[];
}

export interface AdminClient {
  // Users — Authelia's users.yml, each with the directory's `userId` and `status`
  getUsers(): Promise<{ users: AdminUser[] }>;
  createUser(data: {
    username: string;
    displayname: string;
    email: string;
    password: string;
    groups?: string[];
    /**
     * Required once the relay has two domains (`code` `domains_required`);
     * a member of the one domain otherwise. With an external membership no
     * `groups` (400 `external_member_groups`).
     */
    domains?: DomainMembershipInput[];
  }): Promise<{ ok: boolean; user: AdminUser; warnings?: AdminWarning[] }>;
  updateUser(
    username: string,
    data: {
      displayname?: string;
      email?: string;
      password?: string;
      groups?: string[];
      disabled?: boolean;
      /**
       * The user's memberships afterwards, exactly (one change, each
       * membership audited). Refused (409 `external_member_groups`) when the
       * user would be external and hold groups; a group with `.`, `:` or `@`
       * the user does not hold already is refused (400 `reserved_group`).
       */
      domains?: DomainMembershipInput[];
    },
  ): Promise<{ ok: boolean; user: AdminUser; warnings?: AdminWarning[] }>;
  /**
   * Disable a user — the one offboarding action: they cannot sign in, every
   * plugin audience shows them disabled, the user surface refuses them, and
   * their desktop sessions and registry tokens end. Refused (`code`
   * `last_admin`) for the last enabled administrator.
   */
  disableUser(
    username: string,
  ): Promise<{ ok: boolean; user: AdminUser; warnings?: AdminWarning[] }>;
  enableUser(
    username: string,
  ): Promise<{ ok: boolean; user: AdminUser; warnings?: AdminWarning[] }>;
  /**
   * Delete a user: the directory keeps a tombstone (the id and the last
   * known name and address) so plugins' history stays readable; `erase`
   * scrubs it at once. `principalCleared`: Gatekeeper dropped the grants
   * and group memberships under the username (false: the cleanup is
   * pending, and nothing is given to the username until it is done).
   */
  deleteUser(
    username: string,
    options?: { erase?: boolean },
  ): Promise<{
    ok: boolean;
    userId: string | null;
    principalCleared: boolean;
    erased?: boolean;
    warnings?: AdminWarning[];
  }>;
  resetTotp(username: string): Promise<{ ok: boolean; totpUri: string }>;

  // User directory — every user it knows, removed and erased ones too
  getUserDirectory(): Promise<{ directoryId: string; users: DirectoryUserView[] }>;
  /**
   * Erase a removed user: the tombstone is scrubbed to the bare id, their
   * invitations and Gatekeeper's access-request log rows go, and every
   * plugin that had them is sent the erasure. Refused with `code`
   * `user_not_found`, `user_not_removed`, `already_erased` or
   * `gatekeeper_unavailable` (nothing erased).
   */
  eraseDirectoryUser(userId: string): Promise<{
    ok: boolean;
    userId: string;
    erasedAt: string;
    invitationsPurged: number;
    accessLogPurged: number;
  }>;

  // Domains — the relay's base domains and their members (multi-domain relay)
  /** `newUsersNeedDomains`: users and invitations must name their domains (`domains_required`). */
  getDomains(): Promise<{
    domains: DomainView[];
    newUsersNeedDomains: boolean;
    authelia: AutheliaVersionsView;
  }>;
  /** Add a domain, `pending` until activated. Refused when it overlaps one (`code` `domain_overlap`). */
  addDomain(name: string): Promise<{ domain: DomainView }>;
  verifyDomainDns(name: string): Promise<DomainDnsCheck>;
  /** Issue `auth.<name>`, serve its sign-in and admit its members. */
  activateDomain(name: string): Promise<{ domain: DomainView }>;
  /** Refused for the primary (`primary_domain`) and while used (409 `domain_in_use`, `usedBy`). */
  removeDomain(name: string): Promise<unknown>;
  getDomainMembers(name: string): Promise<{ members: DomainMemberView[] }>;
  /**
   * Make `user` (a directory id or a username) a member of the domain — of
   * `kind` (`member` unless named); a user who is one already gets that
   * kind. Making a user with Authelia groups external is refused (409
   * `external_member_groups`).
   */
  addDomainMember(
    name: string,
    user: string,
    options?: { kind?: MembershipKind },
  ): Promise<unknown>;
  removeDomainMember(name: string, user: string): Promise<unknown>;
  /** Move a plugin to another active domain — refused while one of its surfaces is served. */
  setPluginDomain(
    name: string,
    domain: string,
  ): Promise<{ name: string; domain: string; changed: boolean }>;
  /**
   * The language of every page on the domain, or null to clear it
   * (page-language-design.md). 400 `invalid_language`, 404
   * `domain_not_found`; `warnings` when Gatekeeper's projection, the
   * rendering or the auth vhost could not follow (the panel retries).
   */
  setDomainLanguage(
    name: string,
    language: PageLanguage | null,
  ): Promise<{
    domain: Pick<
      DomainView,
      'name' | 'primary' | 'status' | 'createdAt' | 'activatedAt' | 'language'
    >;
    changed: boolean;
    warnings?: AdminWarning[];
  }>;

  // Trusted publisher scopes (trusted-publisher-scopes-design.md)
  /** `@lamalibre` (always trusted), the additional scopes, and both together. */
  getTrustedScopes(): Promise<TrustedScopesView>;
  /**
   * Trust one more npm scope: its plugins then run with the same privileges
   * as Lamalibre's own. 400 `invalid_scope` / `builtin_scope`, 409
   * `scope_already_trusted`, `too_many_scopes`, `registry_credential_required`,
   * `registry_lacks_scope` (the configured registry must host it).
   */
  addTrustedScope(scope: string): Promise<TrustedScopesView>;
  /**
   * Stop trusting a scope. 404 `scope_not_trusted`, 400 `builtin_scope`, 409
   * `scope_in_use` with `plugins` and `policies` that still use it.
   */
  removeTrustedScope(scope: string): Promise<TrustedScopesView>;
  // Mail (mail-design.md §3.5): the relay-wide transport, then a domain's override
  /** The relay's transport and sender, or null when the relay sends no mail. */
  getMailSettings(): Promise<{ transport: MailTransportView | null }>;
  /** Set an `smtp` transport — checked before it is stored; `password` omitted keeps the stored one. */
  setMailSmtp(
    input: SmtpTransportRequest,
  ): Promise<{ transport: MailTransportView; warnings?: AdminWarning[] }>;
  /**
   * Start Google's consent for a `gmail-api` transport: the URL to open,
   * signed in as the sending Workspace user. The transport is stored when
   * Google returns to `https://auth.<primary>/mail/google/callback`; poll
   * {@link AdminClient.getMailSettings}.
   */
  startMailGoogleConsent(
    input: MailGoogleStartRequest,
  ): Promise<{ authorizeUrl: string; expiresAt: string }>;
  /**
   * Change the sender, its name or the daily limit. A `gmail-api` sender
   * other than the account answers a `sender` warning: Gmail sends as it
   * only when it is a send-as address of the account — send a test.
   */
  setMailSender(
    input: MailTransportPatchRequest,
  ): Promise<{ transport: MailTransportView; warnings?: AdminWarning[] }>;
  /** End a provider's limit refusal early, once its console shows the account sending again. */
  resumeMail(): Promise<{ transport: MailTransportView }>;
  /** Remove the relay's transport: Authelia back to its file notifier, Google's token revoked (best effort). */
  clearMailSettings(): Promise<{ removed: boolean; warnings?: AdminWarning[] }>;
  /** Send a test mail in the primary domain's language and brand. */
  sendTestMail(to: string): Promise<{ mail: MailSendResult }>;
  /** A domain's override, or null when it uses the relay's transport and sender. */
  getDomainMail(name: string): Promise<{ transport: MailTransportView | null }>;
  setDomainMailSmtp(
    name: string,
    input: SmtpTransportRequest,
  ): Promise<{ transport: MailTransportView; warnings?: AdminWarning[] }>;
  startDomainMailGoogleConsent(
    name: string,
    input: MailGoogleStartRequest,
  ): Promise<{ authorizeUrl: string; expiresAt: string }>;
  /** A sender of the domain's own over the relay's transport (`PUT …/mail/sender`). */
  setDomainMailSender(
    name: string,
    input: MailSenderRequest,
  ): Promise<{ transport: MailTransportView; warnings?: AdminWarning[] }>;
  /** Change the domain row's sender, name or (own transport only) daily limit. */
  updateDomainMail(
    name: string,
    input: MailTransportPatchRequest,
  ): Promise<{ transport: MailTransportView; warnings?: AdminWarning[] }>;
  resumeDomainMail(name: string): Promise<{ transport: MailTransportView }>;
  clearDomainMail(name: string): Promise<{ removed: boolean; warnings?: AdminWarning[] }>;
  /** Send a test mail in the domain's language and brand, through what its mail resolves to. */
  sendDomainTestMail(name: string, to: string): Promise<{ mail: MailSendResult }>;

  // A domain's brand on its auth pages (per-domain branding)
  /** The brand without its blobs, or null when the domain has none (404 `unknown_domain`). */
  getDomainBranding(name: string): Promise<{ branding: DomainBrandingView | null }>;
  /** Set the fields (created when there is none). 400 `invalid_branding` with `errors`; 409 `revision_mismatch`. */
  updateDomainBranding(name: string, fields: DomainBrandingInput): Promise<DomainBrandingChange>;
  /** Back to the stock page. */
  removeDomainBranding(name: string): Promise<{ removed: boolean; warnings?: AdminWarning[] }>;
  /** The logo as base64 PNG (≤ 512 KiB, ≤ 1024 a side). 400 `invalid_image` (`reason`), 413 `asset_too_large`, 404 `no_branding`. */
  setDomainBrandingLogo(
    name: string,
    data: string,
    options?: { ifRevision?: number },
  ): Promise<DomainBrandingChange>;
  removeDomainBrandingLogo(
    name: string,
  ): Promise<{ removed: boolean; branding: DomainBrandingView; warnings?: AdminWarning[] }>;
  /** The favicon as base64 ICO or PNG (≤ 64 KiB). Refusals as the logo's. */
  setDomainBrandingFavicon(
    name: string,
    data: string,
    options?: { ifRevision?: number },
  ): Promise<DomainBrandingChange>;
  removeDomainBrandingFavicon(
    name: string,
  ): Promise<{ removed: boolean; branding: DomainBrandingView; warnings?: AdminWarning[] }>;
  /** The rendered stylesheet, title and footer, in the domain's language (404 `no_branding`, 503 `authelia_unavailable`). */
  getDomainBrandingPreview(name: string): Promise<DomainBrandingPreview>;

  // Invitations — the administrator's and delegated ones (delegated-invitations-design.md)
  /**
   * The newest invitations, both kinds, optionally of one plugin, one
   * inviter (user id) or one kind; `truncated` when there are more than
   * `filter.limit` (default 500).
   */
  getInvitations(
    filter?: InvitationListFilter,
  ): Promise<{ invitations: InvitationAdminView[]; truncated: boolean }>;
  createInvitation(data: {
    username: string;
    email: string;
    groups?: string[];
    expiresInDays?: number;
    /**
     * The domains the invited user joins on accepting, with their kinds —
     * required as for {@link AdminClient.createUser}; no `groups` with an
     * external membership (400 `external_member_groups`).
     */
    domains?: DomainMembershipInput[];
    /**
     * Whether the link is mailed (mail-design.md §6.1). Omitted: mailed
     * unless `groups` names `admins` or a `feria-*` group
     * ({@link adminInvitationMailDefault}).
     */
    mail?: boolean;
  }): Promise<{
    ok: boolean;
    invitation: unknown;
    token: string;
    inviteUrl: string | null;
    /** What became of the mail; null when it was not to be mailed. */
    mail: MailSendResult | null;
  }>;
  /**
   * A new link for a pending invitation (at most three a day): the old link
   * stops working (mail-design.md §6.1), the token is answered once, as on
   * creation, and the link is mailed when `options.mail` says so — omitted,
   * as on creation ({@link adminInvitationMailDefault} of its groups).
   */
  reissueInvitation(
    id: string,
    options?: { mail?: boolean },
  ): Promise<{
    ok: boolean;
    invitation: unknown;
    token: string;
    inviteUrl: string | null;
    mail: MailSendResult | null;
  }>;
  /**
   * Revoke a pending invitation, delete one that ended; one being accepted
   * is marked (`action: 'marked'`, 202): it ends revoked, and an account its
   * acceptance had already made is disabled. 409 `invitation_has_user` for
   * one that made an account: it is the record of who invited whom.
   */
  revokeInvitation(id: string): Promise<{ ok: boolean; action?: 'revoked' | 'deleted' | 'marked' }>;
  /**
   * Disable everyone the user `inviterUserId` invited by delegated
   * invitation — and, `transitive`, everyone those invited — through the
   * usual offboarding. Returns the user ids disabled.
   */
  disableInvitees(
    inviterUserId: string,
    options?: { transitive?: boolean },
  ): Promise<{ ok: boolean; disabled: string[]; warnings?: AdminWarning[] }>;
  /** A plugin's delegated-invitation policy (off when none was set), and whether it can be invited into. */
  getPluginInvitationPolicy(name: string): Promise<InvitationPolicyView>;
  /**
   * Set a plugin's whole policy: 400 `invalid_policy`, 409
   * `invitations_unavailable` when enabling a plugin that cannot be invited
   * into (no inviting role approved, no restricted web surface); `warnings`
   * when the enabled policies could outgrow Gatekeeper's free grants.
   */
  setPluginInvitationPolicy(
    name: string,
    policy: InvitationPolicyInput,
  ): Promise<InvitationPolicyView>;

  // Sites
  getSites(): Promise<{ sites: unknown[] }>;
  createSite(data: {
    name: string;
    type: string;
    customDomain?: string;
    aliases?: string[];
    spaMode?: boolean;
    autheliaProtected?: boolean;
    /** A managed site's domain (an active one; the primary when absent). */
    domain?: string;
  }): Promise<{ ok: boolean; site: unknown }>;
  deleteSite(id: string): Promise<{ ok: boolean }>;
  updateSite(
    id: string,
    data: {
      spaMode?: boolean;
      autheliaProtected?: boolean;
      allowedUsers?: string[];
      aliases?: string[];
    },
  ): Promise<{ ok: boolean; site: unknown }>;
  getSiteFiles(id: string, path?: string): Promise<{ files: unknown[]; path: string }>;
  uploadSiteFiles(id: string, path: string, files: unknown): Promise<unknown>;
  deleteSiteFile(id: string, filePath: string): Promise<{ ok: boolean }>;
  verifySiteDns(id: string): Promise<unknown>;

  // Certificates
  getCerts(): Promise<{ certs: unknown[] }>;
  renewCert(domain: string): Promise<unknown>;
  rotateMtls(): Promise<unknown>;
  downloadMtls(): Promise<unknown>;
  getAuthMode(): Promise<{ adminAuthMode: string }>;
  getAutoRenewStatus(): Promise<{ active: boolean; nextRun?: string; lastRun?: string }>;
  getAgentCerts(): Promise<{ agents: unknown[] }>;
  generateAgentCert(data: {
    label: string;
    capabilities?: string[];
    allowedSites?: string[];
  }): Promise<unknown>;
  revokeAgentCert(label: string): Promise<{ ok: boolean }>;
  createEnrollmentToken(data: {
    label: string;
    capabilities?: string[];
    allowedSites?: string[];
  }): Promise<{ ok: boolean; enrollmentToken: string; expiresAt: string }>;
  revokeEnrollmentToken(label: string): Promise<{ ok: boolean }>;
  updateAgentCapabilities(label: string, capabilities: string[]): Promise<unknown>;
  updateAgentAllowedSites(label: string, allowedSites: string[]): Promise<unknown>;
  downloadAgentCert(label: string): Promise<unknown>;

  // Services + System
  getServices(): Promise<{ services: unknown[] }>;
  serviceAction(name: string, action: string): Promise<unknown>;
  getSystemStats(): Promise<Record<string, unknown>>;
  triggerPanelUpdate(data: { version: string }): Promise<{ ok: boolean; message: string }>;

  // Logs
  startLogStream(
    service: string,
    onLine: (line: { timestamp: string; message: string }) => void,
  ): () => void;

  // Tickets
  getTicketScopes(): Promise<{ scopes: unknown[] }>;
  createTicketScope(data: Record<string, unknown>): Promise<unknown>;
  deleteTicketScope(name: string): Promise<{ ok: boolean }>;
  getTicketInstances(): Promise<{ instances: unknown[] }>;
  deleteTicketInstance(id: string): Promise<{ ok: boolean }>;
  getTicketAssignments(): Promise<{ assignments: unknown[] }>;
  createTicketAssignment(data: {
    agentLabel: string;
    instanceScope: string;
  }): Promise<{ ok: boolean }>;
  deleteTicketAssignment(agentLabel: string, instanceScope: string): Promise<{ ok: boolean }>;
  getTickets(): Promise<{ tickets: unknown[] }>;
  revokeTicket(id: string): Promise<{ ok: boolean }>;
  getTicketSessions(): Promise<{ sessions: unknown[] }>;
  killTicketSession(id: string): Promise<{ ok: boolean }>;

  // Plugins
  /**
   * The installed plugins — each with the data agents keep of its agent
   * half (`retainedData`) — and, as the top-level `retainedData`, what every
   * agent keeps, of uninstalled plugins too.
   */
  getPlugins(): Promise<{ plugins: unknown[]; retainedData: RetainedAgentData[] }>;
  installPlugin(packageName: string): Promise<unknown>;
  enablePlugin(name: string): Promise<{ ok: boolean }>;
  disablePlugin(name: string): Promise<{ ok: boolean }>;
  /**
   * Uninstall (the plugin must be disabled). A hosted plugin is removed by
   * an operation (202 `{ operation }`) that runs its uninstall pipeline;
   * `force` lets failing pre-teardown hooks pass, `purge` deletes the data
   * directory and service account of the agent half Lamaste installed
   * (kept by default; refused when it installed none). A plugin whose
   * provided scopes other plugins' effective peer edges consume is refused
   * with `code` `peer_dependents` and the `consumers` (required first)
   * unless `breakPeers` — `force` never implies it.
   */
  uninstallPlugin(
    name: string,
    options?: PluginRemovalOptions,
  ): Promise<{ ok: boolean; operation?: unknown }>;
  fetchPluginBundle(name: string): Promise<string>;
  // Agent-hosted plugins with an agent half: which agent hosts the plugin.
  // Hosting and clearing it run the install / uninstall pipelines as
  // operations (202 `{ operation }`). A refused operation rejects with an
  // Error carrying the panel's message and, when it sent them, `code`
  // (`agent_not_eligible`, `push_install_refused`, `hooks_not_approved`),
  // `reasons` (why the agent cannot host the plugin) and `operationId`.
  getPluginHosting(name: string): Promise<{ hosting: unknown }>;
  /**
   * The enrolled machine agents, each eligible to host the plugin or not
   * with the reasons — its `agent.requires` and, when Lamaste installs the
   * agent half, what installing it needs, against the agent's host facts.
   */
  getPluginHostingEligibility(
    name: string,
  ): Promise<{ agents: Array<HostEligibility & { readonly label: string }> }>;
  setPluginHosting(name: string, agentLabel: string): Promise<{ ok: boolean; operation: unknown }>;
  /** `force`, `purge` and `breakPeers` as for {@link AdminClient.uninstallPlugin}. */
  clearPluginHosting(
    name: string,
    options?: PluginRemovalOptions,
  ): Promise<{ ok: boolean; operation: unknown }>;
  rotatePluginHostingSecret(name: string): Promise<{ ok: boolean; hosting: unknown }>;
  // Retained data: what agents keep of the plugin's agent half after it was
  // removed without purge — by the plugin's name, so after it is uninstalled
  // too.
  getPluginRetainedData(name: string): Promise<{ retainedData: RetainedAgentData[] }>;
  /**
   * Purge what agent `agentLabel` keeps of the plugin's agent half — its
   * data directory and account — through the agent's app host helper: an
   * operation (kind `purge-data`), push-install gated as `uninstall`. A
   * refusal rejects as for {@link AdminClient.setPluginHosting}, with `code`
   * `push_install_refused`, `retained_data_in_use` or `agent_not_enrolled`.
   */
  purgePluginRetainedData(
    name: string,
    agentLabel: string,
  ): Promise<{ ok: boolean; operation: unknown }>;
  /**
   * Drop only the relay's record of what agent `agentLabel` keeps; the agent
   * is not touched and the data stays on the machine — for an agent that is
   * gone, or data removed there by hand.
   */
  forgetPluginRetainedData(
    name: string,
    agentLabel: string,
  ): Promise<{ ok: boolean; forgotten: RetainedAgentData }>;
  getPluginOperations(name: string): Promise<{ operations: unknown[] }>;
  // Calls and events between app plugins (slice 8): the relay's applied
  // shelves. A refusal rejects with the panel's message and `code`
  // (`not_declared`, `major_mismatch`, `cycle`, …).
  /** Every applied shelf and its edges, the plugins' declarations, channels and readiness. */
  getPeers(): Promise<PeersView>;
  /** Replace shelf `shelfId`'s edges with its scope graph (`{ <scope>: { provider, consumers } }`). */
  applyPeerShelf(shelfId: string, scopes: PeerShelfScopes): Promise<unknown>;
  removePeerShelf(shelfId: string): Promise<unknown>;
  getPluginOperation(name: string, id: string): Promise<{ operation: unknown }>;
  // Lifecycle hooks and what needs approval — the relay hook set and the
  // agent half Lamaste installs (`hooks.approval.digest` is what to approve)
  // — auto-approve
  getPluginHooks(name: string): Promise<{ hooks: unknown }>;
  // A pending update is approved by its digest, its version, or both; an
  // update with no relay hooks or agent half has no digest (`null`).
  approvePluginHooks(
    name: string,
    digest: string | null,
    version?: string,
  ): Promise<{ ok: boolean; hooks?: unknown; operation?: unknown }>;
  setPluginHooksAutoApprove(
    name: string,
    enabled: boolean,
  ): Promise<{ ok: boolean; autoApprove: boolean }>;
  // Updating an agent-hosted plugin in place
  updatePlugin(
    name: string,
    version?: string,
  ): Promise<{
    ok: boolean;
    upToDate?: boolean;
    pendingUpdate?: unknown;
    operation?: unknown;
  }>;
  discardPluginUpdate(name: string): Promise<{ ok: boolean }>;
  /**
   * The OIDC clients a plugin declares (metadata, never a secret); each
   * user-facing one with its grants — Gatekeeper grants with `resourceType`
   * `oidc-client`, made with {@link AdminClient.createGatekeeperGrant}: what
   * admits an external member of the plugin's domain to the client's
   * sign-in (`grants` null: Gatekeeper could not be read).
   */
  getPluginOidcClients(name: string): Promise<{ clients: PluginOidcClientView[] }>;
  // Settings of an agent-hosted plugin, kept by its agent half: a partial
  // change against the `revision` they were read at; `null` puts a field
  // back to its default or clears a secret. Secrets travel in the body only.
  getPluginSettings(name: string): Promise<PluginSettingsView>;
  updatePluginSettings(
    name: string,
    body: {
      revision: number;
      values?: Record<string, SettingsValue | null>;
      secrets?: Record<string, string | null>;
    },
  ): Promise<PluginSettingsView>;
  // People of an agent-hosted plugin that declares identity (4.5): its
  // block and readiness, audience, entitlements (Gatekeeper plugin grants
  // with roles) and the feed to its agent half. Refused with `code`
  // `no_identity` for a plugin that declares none (the identity view
  // answers it with `declared: null` instead).
  getPluginIdentity(name: string): Promise<{ identity: PluginIdentityView }>;
  /** Members and tombstones, in seq order; `head` is the highest seq. */
  getPluginAudience(name: string): Promise<{ head: number; audience: PluginAudienceRow[] }>;
  /** Role grants on the plugin, and how many of its grants carry no roles (they never count). */
  getPluginEntitlements(
    name: string,
  ): Promise<{ entitlements: PluginEntitlement[]; roleless: number }>;
  /**
   * Give a user or a Lamaste group exactly `roles` on the plugin (replacing
   * the roles it had). Refused with `code` `unknown_roles` (the installed
   * version declares no such role), `user_not_found`, `group_not_found` or
   * `gatekeeper_unavailable`.
   */
  setPluginEntitlement(
    name: string,
    entitlement: EntitlementPrincipal & { roles: string[] },
  ): Promise<{
    ok: boolean;
    entitlement: PluginEntitlement;
    changed: boolean;
    warnings?: AdminWarning[];
  }>;
  /** Revoke every role grant the principal holds on the plugin (`entitlement_not_found` when none). */
  removePluginEntitlement(
    name: string,
    principal: EntitlementPrincipal,
  ): Promise<{ ok: boolean; revoked: number; warnings?: AdminWarning[] }>;
  /** Sync the audience to the agent half now; `reconcile` replays everything and counts mismatches. */
  syncPluginIdentity(
    name: string,
    options?: { reconcile?: boolean },
  ): Promise<{ ok: boolean; result: IdentitySyncResult; sync: PluginIdentityView['sync'] }>;
  // Web surface of an agent-hosted plugin (4.6): the site it owns, serving
  // the shell its server package ships beside its user surface's API.
  // Refusals carry a `code`: `no_web_surface`, `no_identity`, `exists`,
  // `bound_to_tunnel`, `hostname_taken`, `not_bound`, `shared_tunnel`,
  // `tunnel_disabled`, `not_hosted`, `not_approved`, `web_tree`,
  // `gatekeeper`, `domain_not_configured`, `not_found`.
  getPluginWebSurface(name: string): Promise<{ webSurface: PluginWebSurfaceView }>;
  /** Create the site on `subdomain` (default: the declared one) with `accessMode` (default: the declared one). */
  createPluginWebSurface(
    name: string,
    options?: { subdomain?: string; accessMode?: 'authenticated' | 'restricted' },
  ): Promise<{ webSurface: PluginWebSurfaceView }>;
  /**
   * Hand the host of tunnel `tunnelId` — bound as the plugin's user
   * surface, and to nothing else — to its web surface in one reload; the
   * tunnel stays, disabled and unbound.
   */
  movePluginWebSurface(
    name: string,
    tunnelId: string,
  ): Promise<{ webSurface: PluginWebSurfaceView }>;
  /** Delete the site, its trees and the grants on it. */
  deletePluginWebSurface(name: string): Promise<{ ok: boolean }>;
  /**
   * Join plugin `route`'s user surface to the site plugin `name` owns (an
   * application host). Refusals: `invalid_route`, `not_found`,
   * `not_agent_hosted`, `not_plugin_domain`, `served_elsewhere`,
   * `too_many_routes`.
   */
  joinWebSurfaceRoute(name: string, route: string): Promise<{ webSurface: PluginWebSurfaceView }>;
  /** Take a joined route off the site again. */
  leaveWebSurfaceRoute(name: string, route: string): Promise<{ webSurface: PluginWebSurfaceView }>;
  // Native apps (native-apps-design.md): one native client per application
  // host, and its grants — one per person and device.
  listNativeApps(): Promise<{ clients: NativeClientView[] }>;
  createNativeApp(
    data: NativeClientCreateRequest,
  ): Promise<{ client: NativeClientView; warnings?: AdminWarning[] }>;
  /** Change a native client; `{ enabled: false }` disables it (its grants end, no new sign-ins). */
  updateNativeApp(
    clientId: string,
    data: NativeClientUpdateRequest,
  ): Promise<{ client: NativeClientView; warnings?: AdminWarning[] }>;
  /** Delete a native client; its grants end. */
  deleteNativeApp(clientId: string): Promise<{ ok: boolean; warnings?: AdminWarning[] }>;
  listNativeGrants(
    clientId: string,
    filter?: { userId?: string; status?: 'live' | 'ended' | 'all' },
  ): Promise<{ grants: NativeGrantView[] }>;
  revokeNativeGrant(clientId: string, grantId: string): Promise<{ ok: boolean; ended: number }>;
  /** End every grant a person holds with the client. */
  revokeUserNativeGrants(clientId: string, userId: string): Promise<{ ok: boolean; ended: number }>;
  /** A person's grants with every native client. */
  getUserNativeGrants(
    username: string,
    filter?: { status?: 'live' | 'ended' | 'all' },
  ): Promise<{ grants: NativeGrantView[] }>;
  // Push install: what lets the panel install, update and remove what
  // Lamaste installs on an agent while that agent's window is open.
  getPushInstallConfig(): Promise<{
    enabled: boolean;
    defaultPolicy: string;
    policies: unknown[];
    /** How long an agent's window may be opened for, in minutes. */
    windowMinutes: { min: number; max: number };
  }>;
  updatePushInstallConfig(data: { enabled?: boolean; defaultPolicy?: string }): Promise<unknown>;
  getPushInstallPolicies(): Promise<{ policies: unknown[] }>;
  createPushInstallPolicy(data: Record<string, unknown>): Promise<unknown>;
  deletePushInstallPolicy(id: string): Promise<{ ok: boolean }>;
  updatePushInstallPolicy(
    id: string,
    data: {
      name?: string;
      description?: string;
      allowedIps?: string[];
      deniedIps?: string[];
      allowedPlugins?: string[];
      allowedActions?: string[];
    },
  ): Promise<{ ok: boolean; policy: unknown }>;
  /** Open (or reopen) agent `label`'s window for `durationMinutes`, within `windowMinutes`. */
  enablePushInstall(
    label: string,
    data: { durationMinutes: number; policyId?: string },
  ): Promise<{
    ok: boolean;
    label: string;
    pushInstallEnabledUntil: string;
    pushInstallPolicy: string;
  }>;
  disablePushInstall(label: string): Promise<{ ok: boolean }>;
  pushInstallCommand(
    label: string,
    data: { action: string; packageName?: string },
  ): Promise<unknown>;
  getPushInstallSessions(): Promise<{ sessions: unknown[] }>;

  // Audit log and panel notifications
  getAuditLog(query?: {
    plugin?: string;
    action?: string;
    before?: number;
    limit?: number;
  }): Promise<{ entries: unknown[] }>;
  getNotifications(query?: {
    unread?: boolean;
    before?: number;
    limit?: number;
  }): Promise<{ notifications: unknown[]; unread: number }>;
  markNotificationsRead(
    target: { ids: number[] } | { all: true },
  ): Promise<{ ok: boolean; changed: number }>;

  // 2FA
  get2faStatus(): Promise<{ enabled: boolean; setupComplete: boolean }>;
  setup2fa(): Promise<{ uri: string; manualKey: string }>;
  confirm2fa(code: string): Promise<{ enabled: boolean }>;
  verify2fa(code: string): Promise<{ verified: boolean }>;
  disable2fa(code: string): Promise<{ enabled: boolean }>;

  // Storage
  registerStorageServer(data: {
    id: string;
    label: string;
    provider: string;
    region: string;
    bucket: string;
    endpoint: string;
    accessKey: string;
    secretKey: string;
  }): Promise<Record<string, unknown>>;
  getStorageServers(): Promise<{ servers: unknown[] }>;
  deleteStorageServer(id: string): Promise<{ ok: boolean }>;
  createStorageBinding(data: {
    pluginName: string;
    storageServerId: string;
  }): Promise<Record<string, unknown>>;
  getStorageBindings(): Promise<{ bindings: unknown[] }>;
  getStorageBinding(pluginName: string): Promise<Record<string, unknown>>;
  deleteStorageBinding(pluginName: string): Promise<{ ok: boolean }>;

  // Identity
  getIdentitySelf(): Promise<{
    username: string;
    displayName: string;
    email: string;
    groups: string[];
  }>;
  getIdentityUsers(): Promise<{ users: unknown[] }>;
  getIdentityUser(username: string): Promise<{ user: Record<string, unknown> }>;
  getIdentityGroups(): Promise<{ groups: string[] }>;

  // Agents
  getAgents(): Promise<{ agents: unknown[] }>;

  // User Plugin Access
  getUserAccessGrants(): Promise<{ grants: unknown[] }>;
  createUserAccessGrant(data: {
    username: string;
    pluginName: string;
    target?: string;
  }): Promise<{ ok: boolean; grant: unknown }>;
  revokeUserAccessGrant(grantId: string): Promise<{ ok: boolean }>;

  // Tunnels
  getTunnels(): Promise<{ tunnels: unknown[] }>;
  createTunnel(data: {
    subdomain: string;
    port: number;
    description?: string;
    type?: string;
    pluginName?: string;
    agentLabel?: string;
    accessMode?: string;
    maxBodySizeMb?: number;
    /** The base domain the hostname is under (an active one; the primary when absent). */
    domain?: string;
  }): Promise<{ ok: boolean; tunnel: unknown }>;
  /** Enable/disable, move to another carrying agent, change access mode or body limit. */
  updateTunnel(
    id: string,
    data: { enabled?: boolean; agentLabel?: string; accessMode?: string; maxBodySizeMb?: number },
  ): Promise<{ ok: boolean; tunnel: unknown }>;
  deleteTunnel(id: string): Promise<{ ok: boolean }>;
  getTunnelAgentConfig(): Promise<Record<string, unknown>>;
  /**
   * Serve plugin `route`'s user surface (`/api/<route>/app/*`) on the
   * tunnel's host — an enabled, agent-carried app tunnel that is
   * `authenticated` or `restricted`; a route on one host at most (`code`
   * `user_surface_conflict`). The answer's tunnel carries
   * `userSurfaceStatus` (`UserSurfaceRouteStatus` per bound route).
   */
  bindTunnelUserSurface(
    id: string,
    route: string,
    options?: {
      /**
       * Serve a route whose plugin another agent hosts: the administrator's
       * explicit decision that the tunnel's agent may serve the origin of
       * that plugin's users. Lapses when the tunnel changes agent
       * (`cross_agent_unconfirmed`).
       */
      crossAgent?: boolean;
    },
  ): Promise<{ ok: boolean; changed: boolean; tunnel: unknown }>;
  /** Stop serving it there: requests for the route go down the tunnel again. */
  unbindTunnelUserSurface(id: string, route: string): Promise<{ ok: boolean; tunnel: unknown }>;

  // Gatekeeper Groups
  getGatekeeperGroups(): Promise<{ groups: unknown[] }>;
  createGatekeeperGroup(data: {
    name: string;
    description?: string;
    createdBy?: string;
  }): Promise<{ ok: boolean; group: unknown }>;
  updateGatekeeperGroup(
    name: string,
    data: { name?: string; description?: string },
  ): Promise<{ ok: boolean; group: unknown }>;
  deleteGatekeeperGroup(name: string): Promise<{ ok: boolean; deletedGrants: number }>;
  addGatekeeperGroupMembers(
    name: string,
    data: { usernames: string[] },
  ): Promise<{ ok: boolean; group: unknown }>;
  removeGatekeeperGroupMember(
    name: string,
    username: string,
  ): Promise<{ ok: boolean; group: unknown }>;

  // Gatekeeper Grants
  getGatekeeperGrants(filter?: unknown): Promise<{ grants: unknown[] }>;
  createGatekeeperGrant(data: {
    principalType: string;
    principalId: string;
    resourceType: string;
    resourceId: string;
    context?: Record<string, unknown>;
  }): Promise<{ ok: boolean; grant: unknown }>;
  revokeGatekeeperGrant(grantId: string): Promise<{ ok: boolean; grant: unknown }>;

  // Gatekeeper Diagnostics
  checkGatekeeperAccess(
    username: string,
    resourceType: string,
    resourceId: string,
  ): Promise<Record<string, unknown>>;
  bustGatekeeperCache(): Promise<void>;

  // Gatekeeper Settings
  getGatekeeperSettings(): Promise<{ settings: Record<string, unknown> }>;
  updateGatekeeperSettings(
    data: Record<string, unknown>,
  ): Promise<{ ok: boolean; settings: Record<string, unknown> }>;

  // Gatekeeper Access Log
  getAccessRequestLog(
    limit?: number,
    offset?: number,
  ): Promise<{ entries: unknown[]; total: number }>;
  clearAccessRequestLog(): Promise<{ ok: boolean }>;
}

// ---------------------------------------------------------------------------
// AgentClient interface
// ---------------------------------------------------------------------------

/**
 * AgentClient — the data layer abstraction for the agent panel.
 *
 * Each host (desktop app, web agent panel) provides its own implementation:
 * - Desktop app: uses Tauri invoke() -> Rust subprocess calls
 * - Web agent panel: uses apiFetch() with HTTP requests
 */
export interface AgentClient {
  // Status & Control
  getStatus(): Promise<{
    running: boolean;
    pid?: number;
    chiselVersion?: string;
    installed?: boolean;
  }>;
  startAgent(): Promise<unknown>;
  stopAgent(): Promise<unknown>;
  restartAgent(): Promise<unknown>;
  updateAgent(): Promise<unknown>;

  // Tunnels
  getTunnels(): Promise<unknown[]>;
  createTunnel(data: { subdomain: string; port: number; description?: string }): Promise<unknown>;
  toggleTunnel(id: string, data: { enabled: boolean }): Promise<unknown>;
  deleteTunnel(id: string): Promise<unknown>;

  // Services
  scanServices(): Promise<{ services: unknown[]; dockerContainers: unknown[] }>;
  getServiceRegistry(): Promise<{ services: unknown[] }>;
  addCustomService(data: {
    name: string;
    port: number;
    binary?: string;
    processName?: string;
    category: string;
    description: string;
  }): Promise<unknown>;
  removeCustomService(id: string): Promise<unknown>;

  // Logs
  getLogs(): Promise<string>;

  // Configuration
  getConfig(): Promise<Record<string, unknown>>;
  getPanelUrl(): Promise<string>;

  // Certificate
  rotateCertificate(): Promise<unknown>;
  downloadCertificate(): Promise<unknown>;

  // Web Panel
  getPanelExposeStatus(): Promise<{
    enabled: boolean;
    fqdn?: string;
    port?: number;
    running?: boolean;
  }>;
  togglePanelExpose(enabled: boolean): Promise<unknown>;
  startAgentPanel(): Promise<unknown>;
  stopAgentPanel(): Promise<unknown>;

  // Lifecycle
  uninstallAgent(): Promise<unknown>;

  // Plugins
  getAgentPlugins(): Promise<{ plugins: unknown[] }>;
  installAgentPlugin(packageName: string): Promise<{ ok: boolean; plugin: unknown }>;
  enableAgentPlugin(name: string): Promise<unknown>;
  disableAgentPlugin(name: string): Promise<unknown>;
  uninstallAgentPlugin(name: string): Promise<unknown>;
  updateAgentPlugin(name: string): Promise<unknown>;
  fetchAgentPluginBundle(name: string): Promise<{ type: string; source: string }>;
  checkAgentPluginUpdate(name: string): Promise<{
    name: string;
    currentVersion: string;
    latestVersion: string;
    hasUpdate: boolean;
  }>;

  // External links (host-specific)
  openExternal(url: string): Promise<void>;
}
