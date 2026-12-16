import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { UserService } from '../service/user.service';

export const isAuthGuard: CanActivateFn = () => {
  const userService = inject(UserService);
  const router = inject(Router);
  return userService.checkAuth().pipe(
    map(u => {
      if (u) {
        router.navigate(['/']);
        return false;
      } 
      return true;
    }));
};
