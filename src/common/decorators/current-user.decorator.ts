import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export type OrganizationScope = 'all' | 'global' | 'org';

export type RequestUser = {
  sub: string;
  organizationId: string;
  locationId: string | null;
  username: string;
  roles: string[];
  permissions: string[];
  organizationScope?: OrganizationScope;
  // Profile claims carried by the access token. Optional because tokens
  // issued before the profile fields existed (and the system API-key user)
  // have no name — callers fall back to the username.
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  pictureUrl?: string | null;
};

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestUser => {
  const request = ctx.switchToHttp().getRequest<{ user: RequestUser }>();
  return request.user;
});
