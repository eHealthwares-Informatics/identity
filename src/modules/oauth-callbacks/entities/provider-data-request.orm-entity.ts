import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Callback kinds every provider exposes in some form. */
export type ProviderDataRequestKind = 'deauthorize' | 'data_deletion';

/**
 * Processing state of the request:
 *  - `received`   — stored, actions still to be taken (data deletion).
 *  - `processing` — a worker has claimed the row.
 *  - `completed`  — nothing left to do (deauthorize completes on arrival).
 *  - `failed`     — processing error, see `error_message`.
 */
export type ProviderDataRequestStatus =
  | 'received'
  | 'processing'
  | 'completed'
  | 'failed';

/**
 * Inbound provider callbacks that must be kept for compliance — one table for
 * every OAuth provider (facebook, google, apple, …):
 *
 *   POST /auth/{provider}/deauthorize     — a person removed the app.
 *   POST /auth/{provider}/data-deletion   — a person asked for their data to go.
 *
 * Rows are append-only audit records: the raw signed payload is retained so a
 * signature can be re-verified later, and `confirmation_code` is the opaque
 * handle shown to the person (and the key behind the public status page).
 *
 * `provider_user_id` is the provider's own user id; it is a plain indexed text
 * column rather than an FK so the audit survives account deletion — same
 * convention as `user_sessions`.
 */
@Entity('provider_data_requests')
@Index('idx_provider_data_requests_user', ['provider', 'providerUserId'])
@Index('idx_provider_data_requests_kind_status', [
  'provider',
  'kind',
  'status',
])
export class ProviderDataRequestOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** `:provider` path segment (facebook, google, apple, …). */
  @Column({ type: 'text' })
  provider!: string;

  @Column({ type: 'text' })
  kind!: ProviderDataRequestKind;

  /** The provider's own user id (e.g. Facebook `user_id`). */
  @Column({ name: 'provider_user_id', type: 'text', nullable: true })
  providerUserId!: string | null;

  /** Opaque code shown to the person; also the status-page key. */
  @Column({
    name: 'confirmation_code',
    type: 'text',
    nullable: true,
    unique: true,
  })
  confirmationCode!: string | null;

  @Column({ type: 'text', default: 'received' })
  status!: ProviderDataRequestStatus;

  /** False rows are kept deliberately: they are attempted forgeries. */
  @Column({ name: 'signature_valid', type: 'boolean', default: false })
  signatureValid!: boolean;

  /** Raw signed payload exactly as received. */
  @Column({ name: 'signed_request', type: 'text' })
  signedRequest!: string;

  /** Decoded payload, kept for convenience when auditing a row. */
  @Column({ type: 'simple-json', nullable: true })
  payload!: Record<string, unknown> | null;

  @Column({ name: 'request_ip', type: 'text', nullable: true })
  requestIp!: string | null;

  @Column({ name: 'request_user_agent', type: 'text', nullable: true })
  requestUserAgent!: string | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @CreateDateColumn({ name: 'received_at', type: 'timestamptz' })
  receivedAt!: Date;

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt!: Date | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
