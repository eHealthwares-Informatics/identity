import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * One row per (person ↔ module artifact).
 *
 * A doctor can also be a patient, so the pair is scoped by module + artifact
 * type instead of a single foreign key on each side.
 */
@Entity('identity_links')
@Index(['module', 'artifactType', 'artifactId'], { unique: true })
@Index(['userId', 'module', 'artifactType'], { unique: true })
export class IdentityLinkEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId!: string | null;

  @Index()
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  /** 'emr' | 'lis' | 'conversation' */
  @Column({ type: 'text' })
  module!: string;

  /** 'patient' | 'staff' | 'participant' */
  @Column({ name: 'artifact_type', type: 'text' })
  artifactType!: string;

  /** MRN, staff number, participant id. */
  @Column({ name: 'artifact_id', type: 'text' })
  artifactId!: string;

  @Column({ name: 'created_by', type: 'text', nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
