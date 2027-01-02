import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Logger, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CreateRoleDto } from '../dto/create-role.dto';
import { UpdateRoleDto } from '../dto/update-role.dto';
import { RoleResponseDto } from '../dto/role-response.dto';
import { CreateRoleUseCase } from '../services/create-role.use-case';
import { ListRolesUseCase } from '../services/list-roles.use-case';
import { GetRoleUseCase } from '../services/get-role.use-case';
import { UpdateRoleUseCase } from '../services/update-role.use-case';
import { DeleteRoleUseCase } from '../services/delete-role.use-case';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { normalizeTenantId } from '../../../common/tenant-context';

function toResponse(role: { id: string; code: string; name: string; description: string | null; permissionCodes: string[]; jwtExpirySeconds?: number | null }): RoleResponseDto {
  return { id: role.id, code: role.code, name: role.name, description: role.description, permissionCodes: role.permissionCodes, jwtExpirySeconds: role.jwtExpirySeconds };
}

@ApiTags('roles')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('roles')
export class RolesController {
  constructor(
    private readonly createRoleUseCase: CreateRoleUseCase,
    private readonly listRolesUseCase: ListRolesUseCase,
    private readonly getRoleUseCase: GetRoleUseCase,
    private readonly updateRoleUseCase: UpdateRoleUseCase,
    private readonly deleteRoleUseCase: DeleteRoleUseCase,
  ) {
    this.logger = new Logger(RolesController.name);
  }

  private readonly logger: Logger;

  @Post()
  @Permissions('rxsoft.identity.role.create')
  @ApiOperation({ summary: 'Create a role' })
  async create(@Body() payload: CreateRoleDto, @CurrentUser() currentUser: RequestUser): Promise<RoleResponseDto> {
    this.logger.log(
      `Create role attempt: code=${payload.code} organizationId=${currentUser.organizationId ?? null} actor=${currentUser.sub}`,
    );
    try {
      // Roles are organisation-scoped (organization_id is NOT NULL). A super
      // admin must select an organisation before creating one.
      const organizationId = normalizeTenantId(currentUser.organizationId);
      if (!organizationId) {
        throw new BadRequestException(
          'Select an organisation before creating a role',
        );
      }
      const role = await this.createRoleUseCase.execute(payload, organizationId);
      this.logger.log(`Role created: id=${role.id} code=${payload.code} organizationId=${organizationId}`);
      return toResponse(role);
    } catch (error) {
      this.logger.warn(
        `Create role failed: code=${payload.code} organizationId=${currentUser.organizationId ?? null} reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }

  @Get()
  @Permissions('rxsoft.identity.role.read')
  @ApiOperation({ summary: 'List all roles' })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1, description: 'Page number (1-based)' })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 100, description: 'Items per page' })
  @ApiQuery({ name: 'search', required: false, type: String, example: 'admin', description: 'Search by role code or name' })
  async list(
    @Query('page') page = 1,
    // Default is generous so unpaginated callers (the roles async-select in the
    // user create/edit modal) still receive every role; the admin table always
    // sends an explicit limit and paginates normally.
    @Query('limit') limit = 100,
    @Query('search') search: string | undefined,
    @CurrentUser() currentUser: RequestUser,
  ): Promise<{ data: RoleResponseDto[]; meta: { page: number; limit: number; total: number } }> {
    const offset = (page - 1) * limit;
    const result = await this.listRolesUseCase.list({
      organizationId: currentUser.organizationId ?? null,
      offset,
      limit,
      search,
    });
    return {
      data: result.items.map(toResponse),
      meta: { page, limit, total: result.total },
    };
  }

  @Get('catalog')
  @ApiOperation({ summary: 'List requestable roles (codes + names) for any authenticated user' })
  async catalog(@CurrentUser() currentUser: RequestUser): Promise<Array<{ code: string; name: string }>> {
    this.logger.debug(`Role catalog requested: organizationId=${currentUser.organizationId ?? null} user=${currentUser.sub}`);
    const roles = await this.listRolesUseCase.execute(currentUser.organizationId ?? '');
    // Role codes repeat across organisations (one `admin` per org), and a
    // super admin with no org scope receives them all. Dedupe by code so
    // consumers (Select inputs) never see duplicate option values.
    const seen = new Set<string>();
    return roles
      .filter((r) => {
        if (seen.has(r.code)) return false;
        seen.add(r.code);
        return true;
      })
      .map((r) => ({ code: r.code, name: r.name }));
  }

  @Get(':id')
  @Permissions('rxsoft.identity.role.read')
  @ApiOperation({ summary: 'Get a role by ID' })
  async getById(@Param('id') id: string, @CurrentUser() currentUser: RequestUser): Promise<RoleResponseDto> {
    this.logger.debug(`Get role: id=${id} organizationId=${currentUser.organizationId ?? null}`);
    const role = await this.getRoleUseCase.execute(id, currentUser.organizationId ?? '');
    return toResponse(role);
  }

  @Put(':id')
  @Permissions('rxsoft.identity.role.update')
  @ApiOperation({ summary: 'Update a role' })
  async update(@Param('id') id: string, @Body() payload: UpdateRoleDto, @CurrentUser() currentUser: RequestUser): Promise<RoleResponseDto> {
    this.logger.log(
      `Update role attempt: id=${id} organizationId=${currentUser.organizationId ?? null} actor=${currentUser.sub}`,
    );
    try {
      const role = await this.updateRoleUseCase.execute(id, payload, currentUser.organizationId ?? '');
      this.logger.log(`Role updated: id=${id} organizationId=${currentUser.organizationId ?? null}`);
      return toResponse(role);
    } catch (error) {
      this.logger.warn(
        `Update role failed: id=${id} organizationId=${currentUser.organizationId ?? null} reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }

  @Patch(':id')
  @Permissions('rxsoft.identity.role.update')
  @ApiOperation({ summary: 'Update a role (PATCH alias of PUT)' })
  async patch(@Param('id') id: string, @Body() payload: UpdateRoleDto, @CurrentUser() currentUser: RequestUser): Promise<RoleResponseDto> {
    this.logger.log(
      `Patch role attempt: id=${id} organizationId=${currentUser.organizationId ?? null} actor=${currentUser.sub}`,
    );
    try {
      const role = await this.updateRoleUseCase.execute(id, payload, currentUser.organizationId ?? '');
      this.logger.log(`Role patched: id=${id} organizationId=${currentUser.organizationId ?? null}`);
      return toResponse(role);
    } catch (error) {
      this.logger.warn(
        `Patch role failed: id=${id} organizationId=${currentUser.organizationId ?? null} reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }

  @Delete(':id')
  @Permissions('rxsoft.identity.role.delete')
  @ApiOperation({ summary: 'Delete a role' })
  async delete(@Param('id') id: string, @CurrentUser() currentUser: RequestUser): Promise<void> {
    this.logger.log(
      `Delete role attempt: id=${id} organizationId=${currentUser.organizationId ?? null} actor=${currentUser.sub}`,
    );
    try {
      await this.deleteRoleUseCase.execute(id, currentUser.organizationId ?? '');
      this.logger.log(`Role deleted: id=${id} organizationId=${currentUser.organizationId ?? null}`);
    } catch (error) {
      this.logger.warn(
        `Delete role failed: id=${id} organizationId=${currentUser.organizationId ?? null} reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }
}
