import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { Injector, PLATFORM_ID } from '@angular/core';
import { LoggerTestingModule } from 'ngx-logger/testing';
import { of } from 'rxjs';
import { AppInjector, CoreModule } from '@modules/core';
import { StoresModule } from '@modules/stores';
import { IrV3TranslatePipe } from '@modules/shared/pipes/ir-v3-translate.pipe';
import { InnovationDocumentsService } from '@modules/shared/services/innovation-documents.service';
import { PageInnovationSectionRegulationInfoComponent } from './section-regulation-info';

describe('Regulation document parent navigation', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterModule, LoggerTestingModule, CoreModule, StoresModule],
      declarations: [PageInnovationSectionRegulationInfoComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: 'APP_SERVER_ENVIRONMENT_VARIABLES',
          useValue: { BASE_URL: 'http://localhost', BASE_PATH: '/', LOG_LEVEL: 'OFF' }
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { params: { sectionId: 'REGULATIONS_AND_STANDARDS', regulationId: 'OTHER' } } }
        },
        InnovationDocumentsService,
        IrV3TranslatePipe
      ]
    });
    TestBed.overrideComponent(PageInnovationSectionRegulationInfoComponent, { set: { template: '' } });
    AppInjector.setInjector(TestBed.inject(Injector));
    jest
      .spyOn(TestBed.inject(InnovationDocumentsService), 'getDocumentList')
      .mockReturnValue(of({ count: 0, data: [] }));
    jest.spyOn(TestBed.inject(IrV3TranslatePipe), 'transform').mockReturnValue('Other');
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([true, false])('uses an existing parent route for assessor=%s', assessment => {
    const component = TestBed.createComponent(PageInnovationSectionRegulationInfoComponent).componentInstance;
    component.baseUrl = `/${assessment ? 'assessment' : 'accessor'}/innovations/Innovation001`;
    jest.spyOn(component['ctx'].user, 'isAssessment').mockReturnValue(assessment);
    const back = jest.spyOn(component, 'setBackLink');

    component.ngOnInit();

    expect(back).toHaveBeenCalledWith(
      'Go back',
      `${component.baseUrl}/record/sections/REGULATIONS_AND_STANDARDS${assessment ? '' : '/regulations'}`
    );
  });
});
