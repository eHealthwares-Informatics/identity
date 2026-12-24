import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * One-time verification codes issued during clinician sign-up. Codes are
 * stored hashed; only the newest unconsumed row per channel + target is valid.
 */
@Entity('signup_verifications')
@Index('idx_signup_verifications_lookup', ['channel', 'target', 'createdAt'])
export class SignupVerificationOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId!: string | null;

  @Column({ type: 'text', default: 'clinician_signup' })
  purpose!: string;

  // 'email' | 'sms' | 'whatsapp' | 'telegram'
  @Column({ type: 'text' })
  channel!: string;

  /** Email address for the email channel, phone number for phone channels. */
  @Column({ type: 'text' })
  target!: string;

  @Column({ name: 'code_hash', type: 'text' })
  codeHash!: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
  consumedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
