(function initOldUploadPayloadBridge() {
  "use strict";

  if (window.__mythUploadOldUploadBridge) {
    return;
  }

  window.__mythUploadOldUploadBridge = true;

  const PAYLOAD_MODULES = [
    "modules/upload/module-01.decoded.js",
    "modules/upload/module-02.decoded.js",
    "modules/upload/module-03.decoded.js",
  ];

  const DEFAULT_SETTINGS = {
    language: "en",
    theme: "dark",
    features: {
      addSignature: true,
      fps60: true,
      promoVideos: false,
      authorStats: false,
      videoStats: false,
      studioDarkMode: false,
      enhancedStats: false,
      hqUpload: false,
      originalDownload: false,
    },
    isPartner: true,
    isPremium: true,
    hasPartnerAccess: true,
  };

  const DIRECT_PROCESS_MESSAGES = new Set([
    "__EN_PROC_START_REQUEST__",
    "__EN_PROC_STATUS_REQUEST__",
    "__EN_PROC_RESULT_REQUEST__",
  ]);

  const BACKGROUND_PROXY_MESSAGES = {
    __EN_FETCH_REQUEST__: {
      action: "proxyFetch",
      extract(message) {
        return {
          endpoint: message.endpoint,
          params: message.params,
        };
      },
    },
    __EN_DOWNLOAD_REQUEST__: {
      action: "proxyDownload",
      extract(message) {
        return {
          url: message.url,
          filename: message.filename,
        };
      },
    },
    __EN_PROC_REQUEST__: {
      action: "proxyProcess",
      extract(message) {
        return {
          data: message.data,
          filename: message.filename,
        };
      },
      mapResponse(response) {
        return {
          data: response.data,
          usageToken: response.usageToken,
        };
      },
    },
    __EN_PROCESS_COMMIT_REQUEST__: {
      action: "proxyCommitProcessUsage",
      extract(message) {
        return {
          token: message.token,
        };
      },
    },
    __EN_HEARTBEAT_REQUEST__: {
      action: "proxyHeartbeat",
      extract(message) {
        return {
          response: message.response,
        };
      },
    },
    __EN_TRANSFORM_REQUEST__: {
      action: "proxyTransform",
      extract(message) {
        return {
          body: message.body,
          features: message.features,
        };
      },
    },
  };

  injectPayloadModules();
  publishSettings();

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "sync") {
      publishSettings();
    }
  });

  window.addEventListener("message", handlePageMessage, false);

  async function injectPayloadModules() {
    for (const modulePath of PAYLOAD_MODULES) {
      await injectMainWorldScript(modulePath);
    }

    publishSettings();
  }

  function injectMainWorldScript(modulePath) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.async = false;
      script.src = chrome.runtime.getURL(modulePath);

      script.onload = () => {
        script.remove();
        resolve();
      };

      script.onerror = () => {
        script.remove();
        reject(new Error(`Failed to inject ${modulePath}`));
      };

      appendWhenDomHostExists(script);
    });
  }

  function appendWhenDomHostExists(script) {
    const host = document.documentElement || document.head || document.body;

    if (host) {
      host.appendChild(script);
      return;
    }

    requestAnimationFrame(() => appendWhenDomHostExists(script));
  }

  async function publishSettings() {
    const stored = await chrome.storage.sync
      .get(["language", "theme", "featureSettings", "isPartner", "isPremium"])
      .catch(() => ({}));

    const settings = {
      ...DEFAULT_SETTINGS,
      language: stored.language || DEFAULT_SETTINGS.language,
      theme: stored.theme || DEFAULT_SETTINGS.theme,
      features: {
        ...DEFAULT_SETTINGS.features,
        ...(stored.featureSettings || {}),
      },
      isPartner: stored.isPartner !== false,
      isPremium: stored.isPremium !== false,
    };

    settings.hasPartnerAccess = settings.isPartner || settings.isPremium;

    window.postMessage(
      {
        type: "__EN_SETTINGS__",
        settings,
      },
      "*",
    );
  }

  async function handlePageMessage(event) {
    if (event.source !== window || !event.data?.type) {
      return;
    }

    const message = event.data;

    if (message.type === "__EN_GET_SETTINGS__") {
      publishSettings();
      return;
    }

    if (DIRECT_PROCESS_MESSAGES.has(message.type)) {
      await handleDirectProcessMessage(message);
      return;
    }

    const proxy = BACKGROUND_PROXY_MESSAGES[message.type];

    if (proxy) {
      await handleBackgroundProxyMessage(message, proxy);
    }
  }

  async function handleDirectProcessMessage(message) {
    const responseType = message.type.replace("REQUEST", "RESPONSE");

    try {
      const response = await runDirectProcessRequest(message);
      const transfer = response.buffer instanceof ArrayBuffer ? [response.buffer] : [];

      window.postMessage(
        {
          type: responseType,
          id: message.id,
          success: true,
          ...response,
        },
        "*",
        transfer,
      );
    } catch (error) {
      postErrorResponse(responseType, message.id, error);
    }
  }

  async function runDirectProcessRequest(message) {
    if (message.type === "__EN_PROC_START_REQUEST__") {
      return {
        success: true,
        jobId: "local",
        local: true,
      };
    }

    if (message.type === "__EN_PROC_STATUS_REQUEST__") {
      return {
        success: true,
        status: "done",
        progress: 100,
        local: true,
      };
    }

    return {
      buffer: new ArrayBuffer(0),
      usageToken: undefined,
      local: true,
    };
  }

  async function handleBackgroundProxyMessage(message, proxy) {
    const responseType = message.type.replace("REQUEST", "RESPONSE");
    const mapResponse =
      proxy.mapResponse ||
      ((response) => ({
        data: response.data,
      }));

    try {
      const response = await chrome.runtime.sendMessage({
        action: proxy.action,
        ...proxy.extract(message),
      });

      if (response?.error) {
        throw new Error(response.error);
      }

      window.postMessage(
        {
          type: responseType,
          id: message.id,
          success: true,
          ...mapResponse(response || {}),
        },
        "*",
      );
    } catch (error) {
      postErrorResponse(responseType, message.id, error);
    }
  }

  function postErrorResponse(type, id, error) {
    window.postMessage(
      {
        type,
        id,
        success: false,
        error: error.message || String(error),
      },
      "*",
    );
  }

})();
