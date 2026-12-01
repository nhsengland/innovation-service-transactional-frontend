import { Inject, Injectable, PLATFORM_ID, computed, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';

import {
  Observable,
  Subject,
  catchError,
  combineLatest,
  debounceTime,
  filter,
  map,
  of,
  switchMap,
  take,
  tap,
  throwError
} from 'rxjs';
import { DomainUserContext, EMPTY_USER_INFO, UserContextType, UserInfo } from './user.types';
import { UpdateUserInfo, UserContextService } from './user.service';
import { LocalStorageHelper, StringsHelper } from '@app/base/helpers';
import { UserRoleEnum } from '@app/base/enums';
import { isPlatformBrowser } from '@angular/common';
import { EnvironmentVariablesStore } from '@modules/core';
import { DeepPartial } from '@app/base/types';
import isUndefined from 'lodash/isUndefined';
import omitBy from 'lodash/omitBy';

type PendingUserNames = Pick<UserInfo, 'id' | 'givenName' | 'surname' | 'displayName'> &
  Partial<Pick<UserInfo, 'phone'>> & { expiresAt: number };

const PENDING_CONTACT_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class UserContextStore {
  private pendingNames?: PendingUserNames;
  private volatileSelection?: Pick<DomainUserContext, 'id' | 'roleId'>;
  private readonly pendingNamesKey = 'pendingUserNames';

  // State
  private state = signal<UserContextType>({
    user: EMPTY_USER_INFO,
    domainContext: null,
    isStateLoaded: false,
    expiresAt: 0
  });

  // Selectors
  getUserInfo = computed(() => this.state().user);
  getUserContext = computed(() => this.state().domainContext);

  isTermsOfUseAccepted = computed(() => this.getUserInfo().termsOfUseAccepted);
  isFirstTimeSignInDone = computed(() => !!this.getUserInfo().firstTimeSignInAt);
  hasInnovationTransfers = computed(() => this.getUserInfo().hasInnovationTransfers);
  hasInnovationCollaborations = computed(() => this.getUserInfo().hasInnovationCollaborations);
  hasAnnouncements = computed(() => this.mapHasAnnouncements(this.getUserInfo(), this.getUserType()));

  getUserId = computed(() => this.getUserInfo().id);
  getUserType = computed(() => this.getUserContext()?.type); // TODO: Change this to be role instead of type.
  getUserRoleTranslation = computed(() => this.getRoleDescription(this.getUserType() ?? ''));
  getDisplayName = computed(() => {
    const user = this.getUserInfo();
    return StringsHelper.getUserDisplayName(user.givenName, user.surname, user.displayName);
  });
  hasMultipleRoles = computed(() => this.getUserInfo().roles.length > 1);
  getAccessorUnitName = computed(() => this.getUserContext()?.organisationUnit?.name);

  isAccessorType = computed(() =>
    [UserRoleEnum.ACCESSOR, UserRoleEnum.QUALIFYING_ACCESSOR].includes(this.getUserType() as UserRoleEnum)
  );
  isInnovator = computed(() => this.getUserType() === UserRoleEnum.INNOVATOR);
  isAssessment = computed(() => this.getUserType() === UserRoleEnum.ASSESSMENT);
  isAccessor = computed(() => this.getUserType() === UserRoleEnum.ACCESSOR);
  isQualifyingAccessor = computed(() => this.getUserType() === UserRoleEnum.QUALIFYING_ACCESSOR);
  isAdmin = computed(() => this.getUserType() === UserRoleEnum.ADMIN);
  isAccessorOrAssessment = computed(() => this.isAccessorType() || this.isAssessment());

  userUrlBasePath = computed(() => this.mapUserUrlBasePath(this.getUserType()));

  // // State
  isStateLoaded = computed(() => this.state().isStateLoaded);
  isStateLoaded$ = toObservable(this.isStateLoaded);
  hasError = computed(() => this.state().error);
  hasError$ = toObservable(this.hasError);

  // Actions
  fetch$ = new Subject<boolean>();

  constructor(
    @Inject(PLATFORM_ID) private platformId: object,
    private envVariablesStore: EnvironmentVariablesStore,
    private userCtxService: UserContextService
  ) {
    this.pendingNames = this.readPendingNames();
    // Reducers
    this.fetch$
      .pipe(
        debounceTime(100),
        tap(() => {
          this.state.update(state => ({ ...state, isStateLoaded: false, error: undefined }));
        }),
        switchMap(forceRefresh =>
          this.userCtxService.getUserInfo(forceRefresh || !!this.pendingNames).pipe(
            map(user => this.applyPendingNames(user)),
            catchError(error => {
              this.state.update(state => ({ ...state, error }));
              return of(null);
            })
          )
        )
      )
      .subscribe(user => {
        if (user) {
          this.state.update(state => ({
            ...state,
            user,
            isStateLoaded: true
          }));
          this.calculateUserContext(user);
        }
      });
  }

  initializeAuthentication$(forceRefresh = false): Observable<boolean> {
    this.clear();
    this.fetch$.next(forceRefresh);
    return combineLatest([this.isStateLoaded$, this.hasError$]).pipe(
      filter(() => this.isStateLoaded() || this.hasError() !== undefined),
      switchMap(() => {
        if (this.hasError()) {
          return throwError(() => this.hasError());
        }
        return of(true);
      }),
      take(1)
    );
  }

  updateUserInfo$(body: UpdateUserInfo, updateState = true): Observable<{ id: string }> {
    const userId = this.getUserId();
    const names = {
      givenName: body.givenName,
      surname: body.surname,
      displayName: `${body.givenName} ${body.surname}`
    };
    return this.userCtxService.updateUserInfo(body).pipe(
      tap(result => {
        if (!userId || this.getUserId() !== userId || result.id !== userId) {
          return;
        }
        if (isPlatformBrowser(this.platformId)) {
          const phone =
            body.mobilePhone !== undefined
              ? body.mobilePhone
              : this.pendingNames?.id === userId && this.hasValidPendingExpiry(this.pendingNames.expiresAt)
                ? this.pendingNames.phone
                : undefined;
          // Acknowledged contact details are presentation only, never MFA verification.
          this.pendingNames = {
            id: userId,
            ...names,
            ...(phone !== undefined ? { phone } : {}),
            expiresAt: Date.now() + PENDING_CONTACT_TTL_MS
          };
          try {
            sessionStorage.setItem(this.pendingNamesKey, JSON.stringify(this.pendingNames));
          } catch {
            // Storage may be blocked; keep the acknowledgement for this page lifetime.
          }
        }
        if (updateState) {
          this.updateStateOnUserInfoUpdate(body);
        }
      })
    );
  }

  verifyUserSession$(): Observable<boolean> {
    return this.userCtxService.verifyUserSession();
  }

  updateInfo(info: DeepPartial<UserContextType['user']>): void {
    const dataToUpdate = omitBy<DeepPartial<UserContextType>>(info, isUndefined);
    this.state.update(state => ({ ...state, user: { ...state.user, ...dataToUpdate } }));
  }

  clear(): void {
    this.state.set({
      user: EMPTY_USER_INFO,
      domainContext: null,
      isStateLoaded: false,
      error: undefined,
      expiresAt: 0
    });
  }

  signOut(): void {
    this.volatileSelection = undefined;
    this.clear();
    this.clearPendingNames();
    try {
      LocalStorageHelper.removeItem('userContext');
    } catch {
      // Storage restrictions must not prevent sign out.
    }
    try {
      sessionStorage.clear();
    } catch {
      // Storage restrictions must not prevent sign out.
    }
    window.location.replace(`${this.envVariablesStore.APP_URL}/signout`); // Full reload to hit SSR.
  }

  setUserContext(domainContext: UserContextType['domainContext']): void {
    this.volatileSelection = undefined;
    if (isPlatformBrowser(this.platformId)) {
      try {
        if (domainContext) {
          LocalStorageHelper.setObjectItem('userContext', domainContext);
        } else {
          LocalStorageHelper.removeItem('userContext');
        }
      } catch {
        // Keep only the selection across authentication refreshes when storage is unavailable.
        this.volatileSelection = domainContext ? { id: domainContext.id, roleId: domainContext.roleId } : undefined;
      }
    }
    this.state.update(state => ({ ...state, domainContext }));
  }

  getRoleDescription(role: string, plural = false): string {
    switch (role) {
      case 'ADMIN':
        return !plural ? 'Administrator' : 'Administrators';
      case 'ASSESSMENT':
        return !plural ? 'Needs assessor' : 'Needs assessors';
      case 'INNOVATOR':
        return !plural ? 'Innovator' : 'Innovators';
      case 'ACCESSOR':
        return !plural ? 'Accessor' : 'Accessors';
      case 'QUALIFYING_ACCESSOR':
        return !plural ? 'Qualifying accessor' : 'Qualifying accessors';
      default:
        return '';
    }
  }

  private readPendingNames(): PendingUserNames | undefined {
    if (!isPlatformBrowser(this.platformId)) {
      return undefined;
    }
    try {
      const value = JSON.parse(sessionStorage.getItem(this.pendingNamesKey) ?? 'null');
      if (
        value &&
        typeof value.id === 'string' &&
        value.id &&
        typeof value.givenName === 'string' &&
        typeof value.surname === 'string' &&
        typeof value.displayName === 'string' &&
        this.hasValidPendingExpiry(value.expiresAt) &&
        (value.phone === undefined || value.phone === null || typeof value.phone === 'string')
      ) {
        return {
          id: value.id,
          givenName: value.givenName,
          surname: value.surname,
          displayName: value.displayName,
          expiresAt: value.expiresAt,
          ...(value.phone !== undefined ? { phone: value.phone } : {})
        };
      }
    } catch {
      // Invalid or unavailable storage is not an authentication failure.
    }
    this.clearPendingNames();
    return undefined;
  }

  private hasValidPendingExpiry(expiresAt: unknown): expiresAt is number {
    const now = Date.now();
    return (
      typeof expiresAt === 'number' &&
      Number.isFinite(expiresAt) &&
      expiresAt > now &&
      expiresAt <= now + PENDING_CONTACT_TTL_MS
    );
  }

  private clearPendingNames(): void {
    this.pendingNames = undefined;
    if (isPlatformBrowser(this.platformId)) {
      try {
        sessionStorage.removeItem(this.pendingNamesKey);
      } catch {
        // Storage may be blocked.
      }
    }
  }

  private applyPendingNames(user: UserInfo): UserInfo {
    const pending = this.pendingNames;
    if (!pending) {
      return user;
    }
    if (
      !this.hasValidPendingExpiry(pending.expiresAt) ||
      pending.id !== user.id ||
      (pending.givenName === user.givenName &&
        pending.surname === user.surname &&
        pending.displayName === user.displayName &&
        (pending.phone === undefined || pending.phone === user.phone))
    ) {
      this.clearPendingNames();
      return user;
    }
    return {
      ...user,
      givenName: pending.givenName,
      surname: pending.surname,
      displayName: pending.displayName,
      ...(pending.phone !== undefined ? { phone: pending.phone } : {})
    };
  }

  private calculateUserContext(user: UserInfo): void {
    const savedContext =
      this.volatileSelection?.id === user.id
        ? this.volatileSelection
        : LocalStorageHelper.getObjectItem<DomainUserContext>('userContext');
    // Use storage only to remember the selection; role details come from the current account response.
    const savedSelection =
      savedContext?.id === user.id ? user.roles.find(role => role.id === savedContext.roleId) : undefined;
    const selectedRole = savedSelection ?? (user.roles.length === 1 ? user.roles[0] : undefined);

    const context: DomainUserContext | null = selectedRole
      ? {
          id: user.id,
          roleId: selectedRole.id,
          type: selectedRole.role,
          ...(selectedRole.organisation && { organisation: selectedRole.organisation }),
          ...(selectedRole.organisationUnit && { organisationUnit: selectedRole.organisationUnit })
        }
      : null;

    this.setUserContext(context);
  }

  private mapUserUrlBasePath(userType?: UserRoleEnum): string {
    switch (userType) {
      case UserRoleEnum.ADMIN:
        return 'admin';
      case UserRoleEnum.ASSESSMENT:
        return 'assessment';
      case UserRoleEnum.QUALIFYING_ACCESSOR:
      case UserRoleEnum.ACCESSOR:
        return 'accessor';
      case UserRoleEnum.INNOVATOR:
        return 'innovator';
      default:
        return '';
    }
  }

  private mapHasAnnouncements(userInfo: UserInfo, role?: UserRoleEnum) {
    const hasLoginAnnouncements = userInfo.hasLoginAnnouncements;
    if (role && hasLoginAnnouncements) {
      return hasLoginAnnouncements[role] ?? false;
    }
    return false;
  }

  private updateStateOnUserInfoUpdate(body: UpdateUserInfo): void {
    let organisation: undefined | UserInfo['organisations'][0];
    if (body.organisation) {
      const orgToUpdate = this.getUserInfo().organisations.find(o => o.id === body.organisation?.id);
      if (orgToUpdate) {
        organisation = { ...orgToUpdate, ...body.organisation };
      }
    }
    this.updateInfo({
      givenName: body.givenName,
      surname: body.surname,
      displayName: `${body.givenName} ${body.surname}`,
      contactByPhone: body.contactByPhone,
      contactByEmail: body.contactByEmail,
      contactByPhoneTimeframe: body.contactByPhoneTimeframe,
      phone: body.mobilePhone,
      contactDetails: body.contactDetails,
      jobTitle: body.jobTitle,
      organisations: body.organisation && this.isInnovator() ? [organisation] : undefined
    });
  }
}
