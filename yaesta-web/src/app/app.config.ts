import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ActivatedRouteSnapshot, BaseRouteReuseStrategy, RouteReuseStrategy, provideRouter, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { sesionInterceptor } from './services/sesion.interceptor';

class RutasPorSede extends BaseRouteReuseStrategy {
  override shouldReuseRoute(futura: ActivatedRouteSnapshot, actual: ActivatedRouteSnapshot) {
    return super.shouldReuseRoute(futura, actual) && futura.paramMap.get("id") === actual.paramMap.get("id");
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    {provide: RouteReuseStrategy, useClass: RutasPorSede},
    provideRouter(routes,withInMemoryScrolling({anchorScrolling:"enabled"})),
    provideHttpClient(withInterceptors([sesionInterceptor]))
  ]
};
