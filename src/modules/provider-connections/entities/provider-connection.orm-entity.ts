import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/** Lifecycle of a stored provider grant. */
export type ProviderConnectionStatus = 'active' | 'revoked' | 'expired';

/**
 * A provider grant that is NOT a user session — e.g. Facebook Login for
 * Business handing us access to a company's WhatsApp Business assets.
 *
 * These tokens are long-lived and belong to an *organisation*, not to a
 * person, so they are stored separately from `user_sessions` and never touch
 * the JWT pair. One row per provider + provider user; reconnecting updates the
 * row instead of creating duplicates.
 *
 * `access_token` is a bearer credential for the provider API: treat it like a
 * password (restrict DB access, rotate on reconnect). A KMS/envelope
 * encryption pass is the intended follow-up if this ever holds more than
 * WhatsApp connect tokens.
 */
@Entity('provider_connections')
@Unique('uq_provider_connections_subject', ['provider', 'providerUserId'])
@Index('idx_provider_connections_org', ['organizationId'])
@Index('idx_provider_connections_status', ['status'])
export class ProviderConnectionOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** `:provider` segment — facebook, google, … */
  @Column({ type: 'text' })
  provider!: string;

  /** The provider's own user id (Facebook `user_id`). */
  @Column({ name: 'provider_user_id', type: 'text' })
  providerUserId!: string;

  /** Tenant that owns the grant; null until bound to an organisation. */
  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId!: string | null;

  /** Bearer token for the provider API. Secret — never exposed by the API. */
  @Column({ name: 'access_token', type: 'text' })
  accessToken!: string;

  /** Space/comma separated scopes or granted assets. */
  @Column({ name: 'granted_scopes', type: 'text', nullable: true })
  grantedScopes!: string | null;

  /** Provider API domain the token belongs to (e.g. `facebook`). */
  @Column({ name: 'graph_domain', type: 'text', nullable: true })
  graphDomain!: string | null;

  /** Verified signed payload the grant arrived with, for auditing. */
  @Column({ type: 'simple-json', nullable: true })
  payload!: Record<string, unknown> | null;

  @Column({ type: 'text', default: 'active' })
  status!: ProviderConnectionStatus;

  @Column({ name: 'token_expires_at', type: 'timestamptz', nullable: true })
  tokenExpiresAt!: Date | null;

  @Column({ name: 'last_connected_at', type: 'timestamptz' })
  lastConnectedAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
