import { InjectRepository } from '@nestjs/typeorm';
import { Injectable } from '@nestjs/common';
import { Brackets, Repository } from 'typeorm';
import { UserRepository } from './user.repository';
import { User } from '../domains/user.entity';
import { UserOrmEntity } from '../entities/user.orm-entity';
import { IdentityMapper } from '../../auth/mappers/identity.mapper';

@Injectable()
export class TypeormUserRepository implements UserRepository {
  constructor(
    @InjectRepository(UserOrmEntity)
    private readonly userRepository: Repository<UserOrmEntity>,
  ) {}

  /**
   * A super-admin / system token carries `organizationId: ''` (see the JWT
   * guard's system user). Blank means "global — no organisation scope", so it
   * must never be bound as a filter: Postgres rejects '' for the uuid column
   * (`invalid input syntax for type uuid: ""`).
   */
  private scopedOrganizationId(
    organizationId?: string | null,
  ): string | undefined {
    const value =
      typeof organizationId === 'string' ? organizationId.trim() : '';
    return value ? value : undefined;
  }

  async findByUsername(username: string, organizationId?: string | null): Promise<User | null> {
    const where: any = { username };
    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      where.organizationId = org;
    }
    const item = await this.userRepository.findOne({ where, relations: { roles: true } });
    return item ? IdentityMapper.toDomainUser(item) : null;
  }

  async findByPhone(phone: string, organizationId?: string | null): Promise<User | null> {
    const where: any = { phone };
    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      where.organizationId = org;
    }
    // Phones are not unique (legacy shadow rows can share a number): prefer the
    // active account over inactive placeholders.
    const item = await this.userRepository.findOne({
      where,
      relations: { roles: true },
      order: { isActive: 'DESC', createdAt: 'DESC' },
    });
    return item ? IdentityMapper.toDomainUser(item) : null;
  }

  async findByEmail(email: string, organizationId?: string | null): Promise<User | null> {
    const where: any = { email };
    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      where.organizationId = org;
    }
    const item = await this.userRepository.findOne({ where, relations: { roles: true } });
    return item ? IdentityMapper.toDomainUser(item) : null;
  }

  async findByOAuthProvider(
    provider: string,
    providerUserId: string,
    organizationId?: string | null,
  ): Promise<User | null> {
    const where: any = { oauthProvider: provider, oauthProviderId: providerUserId };
    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      where.organizationId = org;
    }
    const item = await this.userRepository.findOne({ where, relations: { roles: true } });
    return item ? IdentityMapper.toDomainUser(item) : null;
  }

  async findById(id: string, organizationId?: string | null): Promise<User | null> {
    const where: any = { id };
    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      where.organizationId = org;
    }
    const item = await this.userRepository.findOne({ where, relations: { roles: true } });
    return item ? IdentityMapper.toDomainUser(item) : null;
  }

  async create(user: User): Promise<User> {
    const entity = this.userRepository.create({
      id: user.id,
      organizationId: user.organizationId,
      locationId: user.locationId,
      username: user.username,
      passwordHash: user.passwordHash,
      isActive: user.isActive,
      phone: user.phone,
      email: user.email,
      loginTimeoutMinutes: user.loginTimeoutMinutes ?? null,
      ...IdentityMapper.profileColumns(user.profile),
      roles: user.roles,
    });

    const saved = await this.userRepository.save(entity);
    const reloaded = await this.userRepository.findOneOrFail({
      where: { id: saved.id },
      relations: { roles: true },
    });
    return IdentityMapper.toDomainUser(reloaded);
  }

  async update(user: User, organizationId?: string | null): Promise<User> {
    const where: any = { id: user.id };
    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      where.organizationId = org;
    }
    const existing = await this.userRepository.findOneOrFail({ where, relations: { roles: true } });

    existing.locationId = user.locationId;
    existing.username = user.username;
    existing.passwordHash = user.passwordHash;
    existing.isActive = user.isActive;
    existing.phone = user.phone;
    existing.email = user.email;
    existing.loginTimeoutMinutes = user.loginTimeoutMinutes ?? null;
    Object.assign(existing, IdentityMapper.profileColumns(user.profile));
    existing.roles = user.roles;

    const saved = await this.userRepository.save(existing);
    const reloaded = await this.userRepository.findOneOrFail({
      where: { id: saved.id },
      relations: { roles: true },
    });
    return IdentityMapper.toDomainUser(reloaded);
  }

  async delete(id: string, organizationId?: string | null): Promise<void> {
    const where: any = { id };
    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      where.organizationId = org;
    }
    const existing = await this.userRepository.findOne({ where });
    if (existing) {
      await this.userRepository.remove(existing);
    }
  }

  async list(
    offset: number,
    limit: number,
    organizationId: string,
    search?: string,
  ): Promise<{ items: User[]; total: number }> {
    const qb = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.roles', 'role')
      .where('user.isActive = :isActive', { isActive: true });

    const org = this.scopedOrganizationId(organizationId);
    if (org) {
      qb.andWhere('user.organizationId = :organizationId', { organizationId: org });
    }

    if (search) {
      qb.andWhere(
        new Brackets((where) => {
          where.orWhere('user.username ILIKE :search', { search: `%${search}%` });
          where.orWhere('user.email ILIKE :search', { search: `%${search}%` });
          where.orWhere('user.phone ILIKE :search', { search: `%${search}%` });
        }),
      );
    }

    const [items, total] = await qb
      .orderBy('user.createdAt', 'DESC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();

    return {
      items: items.map(IdentityMapper.toDomainUser.bind(IdentityMapper)),
      total,
    };
  }
}
