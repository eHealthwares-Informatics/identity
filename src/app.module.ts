import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { RequestMetricsModule } from './common/request-metrics/request-metrics.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TypeOrmModuleOptions } from '@nestjs/typeorm/dist/interfaces/typeorm-options.interface';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { RegistryModule } from './modules/registry/registry.module';
import { RolesModule } from './modules/roles/roles.module';
import { RoleRequestsModule } from './modules/role-requests/role-requests.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { LocationsModule } from './modules/locations/locations.module';
import { ProvisionModule } from './modules/provision/provision.module';
import { OAuthCallbacksModule } from './modules/oauth-callbacks/oauth-callbacks.module';
import { ProviderConnectionsModule } from './modules/provider-connections/provider-connections.module';
import { OrganizationDomainResolverMiddleware } from './common/middleware/organization-domain.resolver.middleware';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import { RequestContextModule } from './common/request-context/request-context.module';

// Named connections used by the provisioner to reach the rxsoft backend and
// emr databases (same PostgreSQL instance as identity in dev). Mandatory:
// provisioning fails fast at boot when either is unreachable. Raw SQL only —
// no entities are mapped on these connections.
const provisionedConnection = (envPrefix: string, defaultDb: string) =>
  TypeOrmModule.forRootAsync({
    name: envPrefix.toLowerCase(),
    inject: [ConfigService],
    useFactory: (config: ConfigService): TypeOrmModuleOptions => ({
      type: 'postgres',
      host: config.get<string>(`${envPrefix}_DB_HOST`, 'localhost'),
      port: Number(config.get<string>(`${envPrefix}_DB_PORT`, '5432')),
      username: config.get<string>(`${envPrefix}_DB_USER`, 'postgres'),
      password: config.get<string>(`${envPrefix}_DB_PASSWORD`, 'postgres'),
      database: config.get<string>(`${envPrefix}_DB_NAME`, defaultDb),
      entities: [],
      synchronize: false,
      logging: config.get<string>('TYPEORM_LOGGING', 'false') === 'true',
    }),
  });

@Module({
  imports: [
    RequestMetricsModule.forRoot('identity'),
    ConfigModule.forRoot({ isGlobal: true }),
    RequestContextModule,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService): TypeOrmModuleOptions => {
        const type = config.get<'postgres' | 'sqlite'>('DB_TYPE', 'postgres');
        return {
          type,
          host: type === 'postgres' ? config.get<string>('DB_HOST', 'localhost') : undefined,
          port: type === 'postgres' ? Number(config.get<string>('DB_PORT', '5432')) : undefined,
          username: type === 'postgres' ? config.get<string>('DB_USER', 'postgres') : undefined,
          password: type === 'postgres' ? config.get<string>('DB_PASSWORD', 'postgres') : undefined,
          database: config.get<string>('DB_NAME', 'identity'),
          autoLoadEntities: true,
          synchronize: config.get<string>('DB_SYNCHRONIZE', 'true') === 'true',
          dropSchema: config.get<string>('DB_DROP_SCHEMA', 'false') === 'true',
          logging: config.get<string>('TYPEORM_LOGGING', 'false') === 'true',
        } as TypeOrmModuleOptions;
      },
    }),
    provisionedConnection('BACKEND', 'rxsoft'),
    provisionedConnection('EMR', 'emr'),
    AuthModule,
    UsersModule,
    RegistryModule,
    RolesModule,
    RoleRequestsModule,
    OrganizationsModule,
    LocationsModule,
    ProvisionModule,
    OAuthCallbacksModule,
    ProviderConnectionsModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      // Origin (ip / user-agent) first: everything downstream, including the
      // session audit rows, reads it.
      .apply(RequestContextMiddleware, OrganizationDomainResolverMiddleware)
      .forRoutes('*');
  }
}
