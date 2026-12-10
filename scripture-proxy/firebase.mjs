import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { scriptureResponse, writeResponse } from './http.mjs';

const apiBibleKey = defineSecret('API_BIBLE_KEY');
const githubPagesOrigin = 'https://aegioka.github.io';
const allowedOrigins = defineString('SCRIPTURE_ALLOWED_ORIGINS', {
  default: githubPagesOrigin,
  description: 'Comma-separated website origins allowed to read NIV Scripture',
});

export const scripture = onRequest({
  region: 'us-central1',
  memory: '256MiB',
  cpu: 1,
  concurrency: 16,
  minInstances: 0,
  maxInstances: 2,
  timeoutSeconds: 120,
  secrets: [apiBibleKey],
}, async (request, reply) => {
  try {
    const path = request.path.replace(/^\/scripture(?=\/|$)/, '') || '/';
    const response = await scriptureResponse(request, {
      apiKey: apiBibleKey.value()?.trim(),
      allowedOrigins: (allowedOrigins.value() || githubPagesOrigin).split(',').map(origin => origin.trim()).filter(Boolean),
      path,
    });
    await writeResponse(reply, response, request.method);
  } catch {
    if (!reply.headersSent) reply.status(500).send('The NIV service is temporarily unavailable.');
    else reply.destroy();
  }
});
