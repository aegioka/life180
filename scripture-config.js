// Set this to the deployed Scripture Worker URL to enable NIV on the public site.
const deployedProxy = '';

export const scriptureProxyUrl = deployedProxy || (
  ['localhost', '127.0.0.1'].includes(location.hostname)
    ? location.protocol + '//' + location.hostname + ':8787'
    : ''
);
