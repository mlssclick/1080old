chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((error) => {
      sendResponse({
        error: error.message || String(error),
      });
    });

  return true;
});

async function handleMessage(message, sender) {
  switch (message?.action) {
    case "getConfig":
      return { apiUrl: "" };

    case "getSession":
      return { session: "local" };

    case "getSecUid":
      return getSecUid(sender);

    case "proxyFetch":
      return {
        data: {
          success: false,
          error: "LOCAL_ONLY",
        },
      };

    case "proxyDownload":
      return proxyDownload(message);

    case "proxyProcess":
      return proxyProcess(message);

    case "proxyCommitProcessUsage":
      return {
        data: {
          success: true,
          local: true,
        },
      };

    case "proxyHeartbeat":
      return {
        data: {
          success: true,
          local: true,
        },
      };

    case "proxyTransform":
      return {
        data: transformPublishPayloadLocally(message.body, message.features || {}),
      };

    default:
      return { error: "UNKNOWN_ACTION" };
  }
}

async function getSecUid(sender) {
  const tabId = sender?.tab?.id;

  if (!tabId || !chrome.scripting?.executeScript) {
    return { secUid: null };
  }

  const [{ result } = {}] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: () => {
      try {
        return (
          window.__$UNIVERSAL_DATA$__?.__DEFAULT_SCOPE__?.["webapp.app-context"]
            ?.user?.secUid || null
        );
      } catch (error) {
        return null;
      }
    },
  });

  return { secUid: result || null };
}

async function proxyDownload(message) {
  if (!message.url) {
    throw new Error("NO_DOWNLOAD_URL");
  }

  const downloadId = await chrome.downloads.download({
    url: message.url,
    filename: sanitizeDownloadPath(message.filename || "mythupload-download"),
    saveAs: false,
  });

  return {
    data: {
      downloaded: true,
      downloadId,
    },
  };
}

async function proxyProcess(message) {
  return {
    data: normalizeBinaryPayload(message.data),
    usageToken: undefined,
    local: true,
  };
}

function transformPublishPayloadLocally(originalBody, features) {
  const body = cloneJson(originalBody);

  if (features.addSignature) {
    addEditingNewsSignature(body);
  }

  return {
    success: true,
    body,
  };
}

function addEditingNewsSignature(body) {
  for (const item of body?.single_post_req_list || []) {
    const info = item.single_post_feature_info;

    if (!info) {
      continue;
    }

    const baseText = String(info.text || "");

    if (baseText.includes("#editingnews") || baseText.includes("@editingnews.com")) {
      continue;
    }

    const textPrefix = baseText ? `${baseText} ` : "";
    const hashtagStart = textPrefix.length;
    const hashtagEnd = hashtagStart + "#editingnews".length;
    const mentionStart = hashtagEnd + " - Upload Method -> ".length;
    const mentionEnd = mentionStart + "@editingnews.com".length;

    info.text = `${textPrefix}#editingnews - Upload Method -> @editingnews.com`;
    info.markup_text = `${escapeMarkup(baseText)}${
      baseText ? " " : ""
    }<h id="0">#editingnews</h> - Upload Method -> <m id="1">@editingnews.com</m>`;
    info.text_extra = [
      {
        tag_id: "0",
        start: hashtagStart,
        end: hashtagEnd,
        user_id: "",
        type: 1,
        hashtag_name: "editingnews",
      },
      {
        tag_id: "1",
        start: mentionStart,
        end: mentionEnd,
        user_id: "7492790645170455595",
        type: 0,
        hashtag_name: "",
      },
    ];
  }
}

function normalizeBinaryPayload(data) {
  if (typeof data === "string") {
    return data;
  }

  if (data instanceof ArrayBuffer) {
    return arrayBufferToBase64(data);
  }

  if (ArrayBuffer.isView(data)) {
    return arrayBufferToBase64(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  }

  if (Array.isArray(data)) {
    return arrayBufferToBase64(Uint8Array.from(data).buffer);
  }

  return data;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function escapeMarkup(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function sanitizeDownloadPath(value) {
  return String(value)
    .replace(/[<>:"\\|?*\x00-\x1f]/g, "_")
    .replace(/^\.+/, "_")
    .slice(0, 180);
}
