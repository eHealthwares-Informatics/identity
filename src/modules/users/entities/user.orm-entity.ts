import { Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinTable, ManyToMany, OneToMany, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

@Entity('users')
@Unique('uq_users_org_username', ['organizationId', 'username'])
// Uniqueness is per organisation: the same clinician can belong to two tenants,
// and the registry (registry.module.ts) treats a contact as free if no user in
// *this* org owns it. A global email index contradicts that and 500s the second
// org's invite. Emails are lowercased on every create path before they land here.
@Index('uq_users_org_email', ['organizationId', 'email'], { unique: true })
@Index('idx_users_oauth_identity', ['oauthProvider', 'oauthProviderId'])
export class UserOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId!: string | null;

  @Column({ name: 'location_id', type: 'text', nullable: true })
  locationId!: string | null;

  @Column({ type: 'text' })
  username!: string;

  @Column({ name: 'domain', type: 'text', nullable: true })
  domain: string | null;

  @Column({ name: 'password_hash', type: 'text' })
  passwordHash!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'text', nullable: true })
  phone?: string;

  @Column({ type: 'text', nullable: true })
  email?: string;

  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  emailVerifiedAt?: Date | null;

  @Column({ name: 'email_verification_code', type: 'text', nullable: true })
  emailVerificationCode?: string | null;

  @Column({ name: 'sms_verification_code', type: 'text', nullable: true })
  smsVerificationCode?: string | null;

  @Column({ name: 'sms_verified_at', type: 'timestamptz', nullable: true })
  smsVerifiedAt?: Date | null;

  @Column({ name: 'whatsapp_verification_code', type: 'text', nullable: true })
  whatsappVerificationCode?: string | null;

  @Column({ name: 'whatsapp_verified_at', type: 'timestamptz', nullable: true })
  whatsappVerifiedAt?: Date | null;

  @Column({ name: 'telegram_verification_code', type: 'text', nullable: true })
  telegramVerificationCode?: string | null;

  @Column({ name: 'telegram_verified_at', type: 'timestamptz', nullable: true })
  telegramVerifiedAt?: Date | null;

  @Column({ name: 'login_timeout_minutes', type: 'integer', nullable: true })
  loginTimeoutMinutes!: number | null;

  // ── Profile (populated from the identity provider on OAuth sign-in) ──

  @Column({ name: 'first_name', type: 'text', nullable: true })
  firstName?: string | null;

  @Column({ name: 'last_name', type: 'text', nullable: true })
  lastName?: string | null;

  @Column({ name: 'display_name', type: 'text', nullable: true })
  displayName?: string | null;

  /** Calendar date only — TypeORM returns/accepts 'YYYY-MM-DD' for `date`. */
  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth?: string | null;

  @Column({ type: 'text', nullable: true })
  gender?: string | null;

  @Column({ name: 'picture_url', type: 'text', nullable: true })
  pictureUrl?: string | null;

  @Column({ type: 'text', nullable: true })
  locale?: string | null;

  @Column({ name: 'oauth_provider', type: 'text', nullable: true })
  oauthProvider?: string | null;

  @Column({ name: 'oauth_provider_id', type: 'text', nullable: true })
  oauthProviderId?: string | null;

  @ManyToMany('RoleOrmEntity', 'users')
  @JoinTable({
    name: 'user_roles',
    joinColumn: { name: 'user_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'role_id', referencedColumnName: 'id' },
  })
  roles!: any[];

  @OneToMany('RefreshTokenOrmEntity', 'user')
  refreshTokens!: any[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt!: Date | null;
}
