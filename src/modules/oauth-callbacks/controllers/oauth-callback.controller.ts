import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { ProviderCallbackDto } from '../dto/provider-callback.dto';
import {
  CallbackContext,
  DataDeletionReply,
  DataRequestStatusView,
  OAuthCallbackService,
} from '../services/oauth-callback.service';

/**
 * App-level OAuth provider callbacks — provider-agnostic by design. Both POSTs
 * are unauthenticated by nature (a provider cannot hold a JWT); the signature
 * in the payload is the authentication, verified by the provider's registered
 * `SignedRequestVerifier`.
 *
 *   POST /auth/:provider/deauthorize
 *   POST /auth/:provider/data-deletion
 *   GET  /auth/:provider/data-deletion/status/:code
 *
 * Publicly reachable as `https://app.ehealthwares.com/api/identity/...`.
 */
@ApiTags('oauth-callbacks')
@Controller('auth')
export class OAuthCallbackController {
  constructor(private readonly service: OAuthCallbackService) {}

  @Public()
  @Post(':provider/deauthorize')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Provider deauthorize callback (signed request)' })
  deauthorize(
    @Param('provider') provider: string,
    @Body() payload: ProviderCallbackDto,
    @Query('signed_request') querySignedRequest: string | undefined,
    @Req() request: Request,
  ): Promise<{ status: 'ok' }> {
    return this.service.recordDeauthorize(
      provider,
      signedRequestOf(payload, querySignedRequest),
      contextOf(request),
    );
  }

  @Public()
  @Post(':provider/data-deletion')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Provider data deletion callback — returns a status URL + code',
  })
  dataDeletion(
    @Param('provider') provider: string,
    @Body() payload: ProviderCallbackDto,
    @Query('signed_request') querySignedRequest: string | undefined,
    @Req() request: Request,
  ): Promise<DataDeletionReply> {
    return this.service.recordDataDeletion(
      provider,
      signedRequestOf(payload, querySignedRequest),
      contextOf(request),
    );
  }

  @Public()
  @Get(':provider/data-deletion/status/:code')
  @ApiOperation({ summary: 'Check the status of a data deletion request' })
  status(
    @Param('provider') provider: string,
    @Param('code') code: string,
  ): Promise<DataRequestStatusView> {
    return this.service.getStatus(provider, code);
  }
}

/**
 * Providers post form-encoded bodies; query is accepted as a fallback so an
 * unparsed content type cannot silently produce an empty call.
 */
function signedRequestOf(
  payload: ProviderCallbackDto,
  querySignedRequest: string | undefined,
): string {
  return (
    payload.signed_request ??
    payload.signedRequest ??
    payload.token ??
    querySignedRequest ??
    ''
  );
}

function contextOf(request: Request): CallbackContext {
  return {
    ip: request.ip ?? null,
    userAgent: request.get('user-agent') ?? null,
  };
}
