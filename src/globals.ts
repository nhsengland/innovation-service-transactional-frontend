import * as appinsights from 'applicationinsights';

import { scrubTelemetryIdentifiers } from './server/utils/telemetry-privacy';

let insights: appinsights.Configuration;

export const initAppInsights = () => {
  if (!insights) {
    insights = appinsights
      .setup(process.env['APPLICATIONINSIGHTS_CONNECTION_STRING'])
      .setDistributedTracingMode(appinsights.DistributedTracingModes.AI_AND_W3C)
      .start();

    const analyticsHashKey = process.env['ANALYTICS_HASH_KEY'];

    appinsights.defaultClient.addTelemetryProcessor((envelope, context) => {
      if (envelope.data.baseData) {
        // Raw user and session identifiers never leave the server: signed-in users are sent as a keyed hash.
        scrubTelemetryIdentifiers(envelope as any, context?.['http.ServerRequest']?.session?.oid, analyticsHashKey);

        // Handle 401 as successes
        if (envelope.data.baseData.responseCode === '401') {
          envelope.data.baseData.success = true;
        }
      }
      return true;
    });
  }

  return appinsights;
};

export const getAppInsightsClient = () => {
  return appinsights.defaultClient;
};
