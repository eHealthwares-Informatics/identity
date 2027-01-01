import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { IdentityLinkEntity } from '../entities/identity-link.entity';
import { IdentityOutboxEntity } from '../entities/identity-outbox.entity';
import {
  normalizeEmail,
  normalizePhone,
  normalizeUsername,
} from './contact-normalizer';

export type ClaimRequest = {
  organizationId?: string | null;
  name?: string;
  phone?: string | null;
  email?: string | null;
  username?: string | null;
  module: string;
  artifactType: string;
  artifactId: string;
  createdBy?: string | null;
  /** Identity role this artifact grants (defaults per module/type). */
  roleCode?: string | null;
};

/** Role an artifact confers on the person it links to. */
const DEFAULT_ROLE_BY_ARTIFACT: Record<string, string> = {
  'emr:patient': 'patient',
  'emr:staff': 'doctor',
  'lis:patient': 'patient',
  'conversation:participant': 'patient',
  'rxsoft:customer': 'customer',
};

function defaultRole(module: string, artifactType: string): string {
  return DEFAULT_ROLE_BY_ARTIFACT[`${module}:${artifactType}`] ?? artifactType;
}

export type Owner = {
  module: string;
  artifactType: string;
  artifactId: string;
  userId: string;
  name?: string | null;
};

/**
 * The people/contact registry.
 *
 * Identity owns the person; every other module claims a link to it instead of
 * keeping its own copy of a phone number. Uniqueness is per organisation, and a
 * clash is refused (with the current owner returned) rather than silently
 * creating a second person for the same number.
 */
@Injectable()
export class IdentityRegistryService {
  private readonly logger = new Logger(IdentityRegistryService.name);

  constructor(
    @InjectRepository(IdentityLinkEntity)
    private readonly links: Repository<IdentityLinkEntity>,
    @InjectRepository(IdentityOutboxEntity)
    private readonly outbox: Repository<IdentityOutboxEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** Who owns this contact in this organisation? Null when it is free. */
  async lookup(input: {
    organizationId?: string | null;
    phone?: string | null;
    email?: string | null;
    username?: string | null;
  }) {
    const org = input.organizationId ?? null;
    const user = await this.findUser(org, input);
    if (!user) return { taken: false, owner: null, userId: null };
    const link = await this.links.findOne({
      where: { userId: user.id },
      order: { createdAt: 'ASC' },
    });
    return {
      taken: true,
      userId: user.id,
      name: [user.first_name, user.last_name].filter(Boolean).join(' ') || null,
      owner: link
        ? {
            module: link.module,
            artifactType: link.artifactType,
            artifactId: link.artifactId,
            userId: link.userId,
          }
        : null,
    };
  }

  /**
   * Link a module artifact to a person, creating a shadow person when none of
   * the supplied contacts exist yet. Idempotent per (module, type, artifact).
   */
  async claim(request: ClaimRequest) {
    const org = request.organizationId ?? null;
    const phone = normalizePhone(request.phone);
    const email = normalizeEmail(request.email);
    const username = normalizeUsername(request.username);

    const existingLink = await this.links.findOne({
      where: {
        module: request.module,
        artifactType: request.artifactType,
        artifactId: request.artifactId,
      },
    });
    if (existingLink) {
      // The artifact is already linked, but a later claim can carry the role
      // the module only learns about downstream (e.g. a questionnaire's
      // defaultRole). Grant it rather than silently dropping it.
      if (request.roleCode) {
        await this.grantRole(
          existingLink.userId,
          org,
          request.roleCode,
        );
      }
      return {
        userId: existingLink.userId,
        linked: true,
        created: false,
        roleCode: request.roleCode ?? undefined,
      };
    }

    const user = await this.findUser(org, { phone, email, username });

    if (user) {
      // A person already holds a different artifact of this type: refuse.
      const clash = await this.links.findOne({
        where: {
          userId: user.id,
          module: request.module,
          artifactType: request.artifactType,
        },
      });
      if (clash && clash.artifactId !== request.artifactId) {
        await this.record('identity.claim.blocked', {
          ...request,
          phone,
          email,
          username,
          conflict: {
            module: clash.module,
            artifactType: clash.artifactType,
            artifactId: clash.artifactId,
          },
        });
        throw new ConflictException({
          message: 'This contact already belongs to another record',
          conflict: {
            module: clash.module,
            artifactType: clash.artifactType,
            artifactId: clash.artifactId,
            userId: user.id,
          },
        });
      }
      const link = await this.links.save(
        this.links.create({
          organizationId: org,
          userId: user.id,
          module: request.module,
          artifactType: request.artifactType,
          artifactId: request.artifactId,
          createdBy: request.createdBy ?? null,
        }),
      );
      const role = request.roleCode ?? defaultRole(request.module, request.artifactType);
      await this.grantRole(user.id, org, role);
      await this.record('identity.person.linked', {
        userId: user.id,
        linkId: link.id,
        roleCode: role,
        ...request,
      });
      return { userId: user.id, linked: true, created: false, roleCode: role };
    }

    // Identity user first: a patient with no login still becomes a person.
    const shadowId = await this.createShadowUser(org, {
      name: request.name,
      phone,
      email,
      username,
    });
    const link = await this.links.save(
      this.links.create({
        organizationId: org,
        userId: shadowId,
        module: request.module,
        artifactType: request.artifactType,
        artifactId: request.artifactId,
        createdBy: request.createdBy ?? null,
      }),
    );
    const role = request.roleCode ?? defaultRole(request.module, request.artifactType);
    await this.grantRole(shadowId, org, role);
    await this.record('identity.person.created', {
      userId: shadowId,
      linkId: link.id,
      roleCode: role,
      ...request,
    });
    return { userId: shadowId, linked: true, created: true, roleCode: role };
  }

  /**
   * Claim every existing artifact in one pass.
   *
   * Blocking can only be trusted once the registry knows about the rows that
   * already exist, so a fresh database is backfilled before enforcement is
   * relied upon. Ambiguous artifacts (a contact already linked elsewhere) are
   * reported, never merged.
   */
  async backfill(
    organizationId: string | null,
    artifacts: Array<{
      module: string;
      artifactType: string;
      artifactId: string;
      name?: string;
      phone?: string | null;
      email?: string | null;
      roleCode?: string | null;
    }>,
  ) {
    let linked = 0;
    const conflicts: Array<{ artifactId: string; owner: unknown }> = [];

    for (const artifact of artifacts) {
      try {
        await this.claim({
          organizationId,
          name: artifact.name,
          phone: artifact.phone,
          email: artifact.email,
          module: artifact.module,
          artifactType: artifact.artifactType,
          artifactId: artifact.artifactId,
          roleCode: artifact.roleCode ?? null,
          createdBy: 'backfill',
        });
        linked += 1;
      } catch (error) {
        if (error instanceof ConflictException) {
          const response = error.getResponse() as Record<string, any>;
          conflicts.push({
            artifactId: artifact.artifactId,
            owner: response?.conflict ?? null,
          });
          continue;
        }
        throw error;
      }
    }

    await this.record('identity.backfill.completed', {
      organizationId,
      linked,
      conflicts: conflicts.length,
    });
    return { linked, conflicts: conflicts.length, details: conflicts };
  }

  /** A person with every link and role code — what the UI badge and menus render. */
  async person(userId: string) {
    const [row] = await this.dataSource.query(
      `select id, username, email, phone, first_name, last_name, organization_id, is_active
         from users where id = $1 and deleted_at is null`,
      [userId],
    );
    if (!row) throw new NotFoundException('Person not found');
    const links = await this.links.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    // Role codes are what the conversation service needs to gate menus.
    const roleRows = await this.dataSource.query(
      `select r.code
         from user_roles ur
         join roles r on r.id = ur.role_id
        where ur.user_id = $1
        order by r.code`,
      [userId],
    );
    const roles = (roleRows as Array<{ code: string }>).map((r) => r.code);
    return { user: row, roles, links };
  }

  /**
   * Change the person's phone number.
   *
   * The number is normalised before it is compared, so `0803...`, `234803...`
   * and `+234 803...` all collide as they should. Uniqueness is per
   * organisation: another person in the same organisation may not already hold
   * the number. An `organizationId` is an assertion about the caller's tenant —
   * a mismatch is reported as not found rather than revealing a cross-org user.
   */
  async updatePhone(input: {
    userId: string;
    phone: string;
    organizationId?: string | null;
  }): Promise<{ userId: string; phone: string }> {
    const phone = normalizePhone(input.phone);
    if (!phone) {
      throw new BadRequestException('A phone number is required');
    }

    const [user] = await this.dataSource.query(
      `select id, organization_id, phone from users
        where id = $1 and deleted_at is null`,
      [input.userId],
    );
    if (!user) throw new NotFoundException('Person not found');

    if (
      input.organizationId != null &&
      user.organization_id !== input.organizationId
    ) {
      // Same response as "absent": the caller must not learn that a person
      // with this id exists in another organisation.
      throw new NotFoundException('Person not found');
    }

    const clash = await this.dataSource.query(
      `select id from users
        where deleted_at is null
          and organization_id is not distinct from $1
          and phone = $2
          and id <> $3
        limit 1`,
      [user.organization_id, phone, input.userId],
    );
    if (clash.length) {
      throw new ConflictException(
        'That phone number is already in use in this organisation',
      );
    }

    await this.dataSource.query(
      `update users set phone = $2, updated_at = now() where id = $1`,
      [input.userId, phone],
    );

    return { userId: input.userId, phone };
  }

  /** Backfill entry point for a fresh database: link artifacts to people. */
  async reconcile(organizationId?: string | null) {
    const rows = await this.dataSource.query(
      `select organization_id, module, artifact_type, artifact_id, count(*) c
         from identity_links
        where ($1::uuid is null or organization_id = $1)
        group by 1,2,3,4 having count(*) > 1`,
      [organizationId ?? null],
    );
    await this.record('identity.reconciliation.completed', {
      organizationId: organizationId ?? null,
      duplicates: rows.length,
    });
    return { duplicates: rows.length, rows };
  }

  /**
   * Give the person the role their new artifact implies.
   *
   * A phone that already exists in identity is not a new person: the module is
   * another hat the same person wears, so linking adds the role instead.
   */
  private async grantRole(userId: string, organizationId: string | null, roleCode: string) {
    const rows = await this.dataSource.query(
      `select id from roles where code = $1 and ($2::uuid is null or organization_id = $2) limit 1`,
      [roleCode, organizationId],
    );
    if (!rows.length) {
      this.logger.warn(`[registry] role "${roleCode}" is not provisioned for this organisation`);
      return;
    }
    await this.dataSource.query(
      `insert into user_roles (user_id, role_id) values ($1, $2) on conflict do nothing`,
      [userId, rows[0].id],
    );
  }

  private async record(eventType: string, payload: Record<string, any>) {
    await this.outbox.save(
      this.outbox.create({
        organizationId: payload.organizationId ?? null,
        eventType,
        payload,
        status: 'pending',
        attempts: 0,
        deliveredAt: null,
      }),
    );
  }

  private async findUser(
    organizationId: string | null,
    contact: { phone?: string | null; email?: string | null; username?: string | null },
  ): Promise<{ id: string; first_name?: string; last_name?: string } | null> {
    const phone = normalizePhone(contact.phone);
    const email = normalizeEmail(contact.email);
    const username = normalizeUsername(contact.username);
    if (!phone && !email && !username) return null;

    const rows = await this.dataSource.query(
      `select id, first_name, last_name from users
        where deleted_at is null
          and ($1::uuid is null or organization_id = $1)
          and (
                ($2::text is not null and phone = $2)
             or ($3::text is not null and lower(email) = $3)
             or ($4::text is not null and lower(username) = $4)
          )
        limit 1`,
      [organizationId, phone, email, username],
    );
    return rows[0] ?? null;
  }

  private async createShadowUser(
    organizationId: string | null,
    person: {
      name?: string;
      phone?: string | null;
      email?: string | null;
      username?: string | null;
    },
  ): Promise<string> {
    const [first, ...rest] = (person.name ?? 'Unknown').trim().split(/\s+/).filter(Boolean);
    const firstName = first || 'Unknown';
    const lastName = rest.join(' ');
    const clean = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const firstPart = clean(firstName);
    const lastPart = clean(lastName);
    const derivedUsername =
      firstPart && lastPart
        ? `${firstPart}.${lastPart}`
        : firstPart && firstPart !== 'unknown'
          ? firstPart
          : null;
    const fallbackUsername = person.phone
      ? `person_${person.phone.replace(/\D/g, '')}`
      : `person_${Date.now()}`;
    const baseUsername =
      normalizeUsername(person.username) ?? derivedUsername ?? fallbackUsername;
    const username = await this.uniqueShadowUsername(organizationId, baseUsername);

    const rows = await this.dataSource.query(
      `insert into users
         (organization_id, location_id, username, password_hash, is_active,
          phone, email, first_name, last_name, created_at, updated_at)
       values ($1, null, $2, '', false, $3, $4, $5, $6, now(), now())
       returning id`,
      [
        organizationId,
        username,
        person.phone,
        person.email,
        firstName,
        lastName || null,
      ],
    );
    this.logger.log(`[registry] shadow person created for ${username}`);
    return rows[0].id;
  }

  /** Append a numeric suffix when the derived shadow username is already taken. */
  private async uniqueShadowUsername(
    organizationId: string | null,
    base: string,
  ): Promise<string> {
    let candidate = base;
    let suffix = 1;
    for (;;) {
      const rows = await this.dataSource.query(
        `select 1 from users
          where organization_id is not distinct from $1::uuid
            and username = $2
          limit 1`,
        [organizationId, candidate],
      );
      if (!rows?.length) return candidate;
      candidate = `${base}${suffix}`;
      suffix += 1;
    }
  }
}
