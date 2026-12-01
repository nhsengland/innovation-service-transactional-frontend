import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { CoreComponent } from '@app/base';

import {
  InnovationDocumentInfoOutDTO,
  InnovationDocumentsService
} from '@modules/shared/services/innovation-documents.service';
import { ContextInnovationType, InnovationStatusEnum } from '@modules/stores';
import { getAllSectionsListV3 } from '@modules/stores/innovation/innovation-record/ir-versions.config';

@Component({
  selector: 'shared-pages-innovation-documents-document-info',
  templateUrl: './document-info.component.html'
})
export class PageInnovationDocumentInfoComponent extends CoreComponent implements OnInit {
  innovation: ContextInnovationType;
  innovationId: string;
  documentId: string;
  pageStep: 'INFO' | 'DELETE' = 'INFO';
  baseUrl: string;
  returnUrl?: string;

  documentInfo: null | (InnovationDocumentInfoOutDTO & { locationLink: null | string }) = null;

  pageData: {
    queryParams: {
      evidenceId?: string;
    };
  };

  // Flags
  canDelete = false;

  constructor(
    private activatedRoute: ActivatedRoute,
    private innovationDocumentsService: InnovationDocumentsService
  ) {
    super();

    this.innovation = this.ctx.innovation.info();
    this.innovationId = this.activatedRoute.snapshot.params.innovationId;
    this.documentId = this.activatedRoute.snapshot.params.documentId;
    this.baseUrl = `${this.ctx.user.userUrlBasePath()}/innovations/${this.innovationId}`;
    this.returnUrl = this.getInternalReturnUrl(this.activatedRoute.snapshot.queryParams.returnUrl);

    this.pageData = {
      queryParams: {
        evidenceId: this.activatedRoute.snapshot.queryParams.evidenceId
      }
    };
  }

  ngOnInit(): void {
    this.gotoInfoPage();

    this.innovationDocumentsService.getDocumentInfo(this.innovationId, this.documentId).subscribe({
      next: response => {
        this.documentInfo = {
          ...response,
          locationLink:
            response.context.type === 'INNOVATION_SECTION'
              ? (getAllSectionsListV3(this.ctx.schema.irSchemaInfo()).find(item => item.value === response.context.id)
                  ?.label ?? '[Archived section]')
              : null
        };

        if (this.pageData.queryParams.evidenceId) {
          this.setPageTitle(this.documentInfo.name, { hint: `${this.documentInfo.context.name}`, width: 'full' });
        }

        this.canDelete = response.canDelete;
        this.setInfoBackLink();

        this.setPageStatus('READY');
      },
      error: () => {
        this.setPageStatus('ERROR');
        this.setAlertUnknownError();
      }
    });
  }

  gotoInfoPage() {
    this.setInfoBackLink();

    this.setPageTitle('Document details', { width: '2.thirds' });
    this.pageStep = 'INFO';
  }

  private setInfoBackLink(): void {
    if (this.returnUrl) {
      this.setBackLink('Go back', this.returnUrl);
    } else if (['/sections', '/support-summary'].some(i => this.ctx.layout.previousUrl()?.includes(i))) {
      this.setBackLink('Go back');
    } else if (this.ctx.user.isInnovator() && this.innovation.status === InnovationStatusEnum.CREATED) {
      // Drafts can open document details, but cannot open the general Documents list.
      // Recover the persisted parent when a reload has cleared the navigation history.
      const context = this.documentInfo?.context;
      let parent = `${this.baseUrl}/record`;
      if (context && ['INNOVATION_SECTION', 'INNOVATION_EVIDENCE'].includes(context.type) && context.descriptionUrl) {
        parent = context.descriptionUrl;
      } else if (context?.type === 'INNOVATION_REGULATIONS') {
        parent = `${this.baseUrl}/record/sections/REGULATIONS_AND_STANDARDS/regulations/${context.id}`;
      }
      this.setBackLink('Go back', parent);
    } else {
      this.setBackLink('Go back', `${this.baseUrl}/documents`);
    }
  }

  private getInternalReturnUrl(returnUrl?: string): string | undefined {
    return returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//') ? returnUrl : undefined;
  }

  gotoDeletePage() {
    this.resetAlert();
    this.setPageTitle('Are you sure you want to delete this document?', { width: 'full' });
    this.setBackLink('Go back', this.gotoInfoPage.bind(this));
    this.pageStep = 'DELETE';
  }

  onDelete() {
    this.innovationDocumentsService.deleteDocument(this.innovationId, this.documentId).subscribe({
      next: () => {
        this.setRedirectAlertSuccess('The document was deleted');
        this.redirectTo(this.deletedDocumentRedirectUrl(), { action: 'deleted' });
      },
      error: () => {
        this.setPageStatus('ERROR');
        this.setAlertUnknownError();
      }
    });
  }

  private deletedDocumentRedirectUrl(): string {
    if (this.documentInfo?.context.descriptionUrl) {
      return this.documentInfo.context.descriptionUrl;
    }

    if (this.documentInfo?.context.type === 'INNOVATION_REGULATIONS') {
      return `${this.baseUrl}/record/sections/REGULATIONS_AND_STANDARDS/regulations/${this.documentInfo.context.id}`;
    }

    return `${this.baseUrl}/documents`;
  }
}
