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

  const SETTINGS = {
    language: "en",
    theme: "dark",
    features: {
      fps60: true,
    },
    isPartner: true,
    isPremium: true,
    hasPartnerAccess: true,
  };

  injectPayloadModules();
  postSettings();
  window.addEventListener("message", handlePayloadMessage, false);

  async function injectPayloadModules() {
    for (const modulePath of PAYLOAD_MODULES) {
      await injectPageScript(modulePath);
    }

    postSettings();
  }

  function injectPageScript(modulePath) {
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

      appendScript(script);
    });
  }

  function appendScript(script) {
    const host = document.documentElement || document.head || document.body;

    if (host) {
      host.appendChild(script);
      return;
    }

    requestAnimationFrame(() => appendScript(script));
  }

  function handlePayloadMessage(event) {
    if (event.source !== window || !event.data?.type) {
      return;
    }

    const message = event.data;

    if (message.type === "__EN_GET_SETTINGS__") {
      postSettings();
      return;
    }

    if (message.type === "__EN_TRANSFORM_REQUEST__") {
      postSuccess(message, {
        data: {
          success: true,
          body: cloneJson(message.body),
        },
      });
      return;
    }

    if (message.type === "__EN_PROC_REQUEST__") {
      postSuccess(message, {
        data: message.data,
        usageToken: undefined,
      });
      return;
    }

    if (message.type === "__EN_PROC_START_REQUEST__") {
      postSuccess(message, {
        success: true,
        jobId: "local",
      });
      return;
    }

    if (message.type === "__EN_PROC_STATUS_REQUEST__") {
      postSuccess(message, {
        success: true,
        status: "done",
        progress: 100,
      });
      return;
    }

    if (message.type === "__EN_PROC_RESULT_REQUEST__") {
      const buffer = new ArrayBuffer(0);
      window.postMessage(
        {
          type: "__EN_PROC_RESULT_RESPONSE__",
          id: message.id,
          success: true,
          buffer,
          usageToken: undefined,
        },
        "*",
        [buffer],
      );
      return;
    }

  }

  function postSettings() {
    window.postMessage(
      {
        type: "__EN_SETTINGS__",
        settings: SETTINGS,
      },
      "*",
    );
  }

  function postSuccess(request, payload) {
    window.postMessage(
      {
        type: request.type.replace("REQUEST", "RESPONSE"),
        id: request.id,
        success: true,
        ...payload,
      },
      "*",
    );
  }

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }
})();
