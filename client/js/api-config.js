(() => {
  const isLocalLiveServer =
    window.location.port === '5500' &&
    ['localhost', '127.0.0.1'].includes(window.location.hostname);

  window.API_BASE_URL = isLocalLiveServer
    ? `${window.location.protocol}//${window.location.hostname}:3000`
    : window.location.origin;
})();
