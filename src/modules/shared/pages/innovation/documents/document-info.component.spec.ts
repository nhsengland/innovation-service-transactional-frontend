import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { Injector, PLATFORM_ID } from '@angular/core';
import { LoggerTestingModule } from 'ngx-logger/testing';
import { of } from 'rxjs';

import { CoreModule, AppInjector } from '@modules/core';
import { InnovationStatusEnum, StoresModule } from '@modules/stores';
import { InnovationDocumentsService } from '@modules/shared/services/innovation-documents.service';
import { UserRoleEnum } from '@app/base/enums';

import { PageInnovationDocumentInfoComponent } from './document-info.component';

describe('Shared/Pages/Innovation/Documents/PageInnovationDocumentInfoComponent', () => {
  let component: PageInnovationDocumentInfoComponent;
  let fixture: ComponentFixture<PageInnovationDocumentInfoComponent>;
  let innovationDocumentsService: InnovationDocumentsService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterModule, LoggerTestingModule, CoreModule, StoresModule],
      declarations: [PageInnovationDocumentInfoComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: 'APP_SERVER_ENVIRONMENT_VARIABLES',
          useValue: { BASE_URL: 'http://localhost', BASE_PATH: '/', LOG_LEVEL: 'OFF' }
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              params: { innovationId: 'Innovation001', documentId: 'Document001' },
              queryParams: {}
            }
          }
        },
        InnovationDocumentsService
      ]
    });

    TestBed.overrideComponent(PageInnovationDocumentInfoComponent, { set: { template: '' } });

    AppInjector.setInjector(TestBed.inject(Injector));
    innovationDocumentsService = TestBed.inject(InnovationDocumentsService);
  });

  it('redirects to the regulation details page after deleting a regulation document', () => {
    innovationDocumentsService.deleteDocument = () => of(void 0);

    fixture = TestBed.createComponent(PageInnovationDocumentInfoComponent);
    component = fixture.componentInstance;
    component.documentInfo = {
      id: 'Document001',
      context: {
        type: 'INNOVATION_REGULATIONS',
        id: 'CE_UKCA_CLASS_I',
        label: 'Regulations'
      },
      name: 'Class I certificate',
      createdAt: '2026-07-04T00:00:00.000Z',
      createdBy: { name: 'User', role: UserRoleEnum.INNOVATOR, description: 'User, Innovator' },
      file: { id: 'File001', name: 'file.pdf', extension: 'pdf', size: 1000, url: 'https://example.com/file.pdf' },
      canDelete: true,
      locationLink: null
    };
    const redirectSpy = jest.spyOn(component, 'redirectTo').mockImplementation();

    component.onDelete();

    expect(redirectSpy).toHaveBeenCalledWith(
      `${component.baseUrl}/record/sections/REGULATIONS_AND_STANDARDS/regulations/CE_UKCA_CLASS_I`,
      { action: 'deleted' }
    );
  });

  it('uses the explicit return URL for the document details back link', () => {
    fixture = TestBed.createComponent(PageInnovationDocumentInfoComponent);
    component = fixture.componentInstance;
    component.returnUrl =
      '/innovator/innovations/Innovation001/record/sections/REGULATIONS_AND_STANDARDS/regulations/DTAC';
    const backLinkSpy = jest.spyOn(component, 'setBackLink');

    component.gotoInfoPage();

    expect(backLinkSpy).toHaveBeenCalledWith('Go back', component.returnUrl);
  });

  describe('draft document navigation after reloading', () => {
    beforeEach(() => {
      fixture = TestBed.createComponent(PageInnovationDocumentInfoComponent);
      component = fixture.componentInstance;
      component.innovation = { ...component.innovation, status: InnovationStatusEnum.CREATED };
      jest.spyOn(component['ctx'].user, 'isInnovator').mockReturnValue(true);
      jest.spyOn(component['ctx'].layout, 'previousUrl').mockReturnValue(null);
    });

    afterEach(() => jest.restoreAllMocks());

    it('uses the accessible record while the document context is still loading', () => {
      const back = jest.spyOn(component, 'setBackLink');

      component.gotoInfoPage();

      expect(back).toHaveBeenCalledWith('Go back', `${component.baseUrl}/record`);
    });

    it('uses the persisted evidence parent once document information loads', () => {
      const parent = `${component.baseUrl}/record/sections/EVIDENCE_OF_EFFECTIVENESS/evidences/Evidence001`;
      jest
        .spyOn(innovationDocumentsService, 'getDocumentInfo')
        .mockReturnValue(
          of({ context: { type: 'INNOVATION_EVIDENCE', id: 'Evidence001', descriptionUrl: parent } } as NonNullable<
            PageInnovationDocumentInfoComponent['documentInfo']
          >)
        );
      const back = jest.spyOn(component, 'setBackLink');

      component.ngOnInit();

      expect(back).toHaveBeenLastCalledWith('Go back', parent);
    });

    it('returns to a section parent when cancelling document deletion', () => {
      const parent = `${component.baseUrl}/record/sections/TESTING_WITH_USERS`;
      component.documentInfo = {
        context: { type: 'INNOVATION_SECTION', id: 'TESTING_WITH_USERS', descriptionUrl: parent }
      } as NonNullable<PageInnovationDocumentInfoComponent['documentInfo']>;
      const back = jest.spyOn(component, 'setBackLink');
      component.gotoDeletePage();

      component.gotoInfoPage();

      expect(back).toHaveBeenLastCalledWith('Go back', parent);
      expect(component.pageStep).toBe('INFO');
    });

    it('preserves the normal section history when it exists', () => {
      jest
        .spyOn(component['ctx'].layout, 'previousUrl')
        .mockReturnValue('/innovator/innovations/Innovation001/record/sections/all');
      const back = jest.spyOn(component, 'setBackLink');

      component.gotoInfoPage();

      expect(back).toHaveBeenCalledWith('Go back');
    });

    it('preserves an explicit return URL for a draft', () => {
      component.returnUrl = '/innovator/innovations/Innovation001/record/sections/all';
      const back = jest.spyOn(component, 'setBackLink');

      component.gotoInfoPage();

      expect(back).toHaveBeenCalledWith('Go back', component.returnUrl);
    });

    it('returns to the persisted regulation parent for a draft', () => {
      component.documentInfo = { context: { type: 'INNOVATION_REGULATIONS', id: 'DTAC' } } as NonNullable<
        PageInnovationDocumentInfoComponent['documentInfo']
      >;
      const back = jest.spyOn(component, 'setBackLink');

      component.gotoInfoPage();

      expect(back).toHaveBeenCalledWith(
        'Go back',
        `${component.baseUrl}/record/sections/REGULATIONS_AND_STANDARDS/regulations/DTAC`
      );
    });

    it('keeps the existing fallback for other roles', () => {
      jest.spyOn(component['ctx'].user, 'isInnovator').mockReturnValue(false);
      const back = jest.spyOn(component, 'setBackLink');

      component.gotoInfoPage();

      expect(back).toHaveBeenCalledWith('Go back', `${component.baseUrl}/documents`);
    });

    it('keeps the existing documents fallback for submitted innovations', () => {
      component.innovation = { ...component.innovation, status: InnovationStatusEnum.IN_PROGRESS };
      const back = jest.spyOn(component, 'setBackLink');

      component.gotoInfoPage();

      expect(back).toHaveBeenCalledWith('Go back', `${component.baseUrl}/documents`);
    });
  });
});
