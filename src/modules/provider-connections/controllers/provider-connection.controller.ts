import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { CreateProviderConnectionDto } from '../dto/create-provider-connection.dto';
import {
  ProviderConnectionService,
  ProviderConnectionView,
} from '../services/provider-connection.service';

/**
 * Business grants (provider → organisation), not user sessions.
 *
 *   POST /auth/:provider/business-connection        (public, HMAC-verified)
 *   GET  /auth/:provider/business-connection/:id    (public by opaque uuid)
 *   GET  /auth/business-connections                 (auth, own organisation)
 *   POST /auth/business-connections/:id/revoke      (auth, own organisation)
 *
 * The POST is public because the browser holds the grant, not a JWT — the
 * signed_request HMAC is the authentication. The token itself is never
 * returned by any endpoint.
 */
@ApiTags('provider-connections')
@Controller('auth')
export class ProviderConnectionController {
  constructor(private readonly service: ProviderConnectionService) {}

  @Public()
  @Post(':provider/business-connection')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Store a business grant (signed_request verified)' })
  create(
    @Param('provider') provider: string,
    @Body() payload: CreateProviderConnectionDto,
  ): Promise<ProviderConnectionView> {
    return this.service.upsert(provider, payload);
  }

  @Public()
  @Get(':provider/business-connection/:id')
  @ApiOperation({ summary: 'Status of a stored business grant' })
  get(
    @Param('id') id: string,
  ): Promise<ProviderConnectionView> {
    return this.service.findById(id);
  }

  @Get('business-connections')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "The caller organisation's stored grants" })
  list(
    @Query('provider') provider: string | undefined,
    @CurrentUser() user: RequestUser,
  ): Promise<ProviderConnectionView[]> {
    return this.service.listForOrganization(user.organizationId ?? '', provider);
  }

  @Post('business-connections/:id/revoke')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke a stored grant' })
  revoke(@Param('id') id: string): Promise<ProviderConnectionView> {
    return this.service.revoke(id);
  }
}
