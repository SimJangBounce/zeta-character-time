// [바깥 페이지] 제타가 서버에서 받는 응답의 사본을 읽어 room.js에 넘긴다.
// 새 요청을 보내지 않고, 로그인 토큰이나 쿠키도 읽지 않는다.
(() => {
  const API = /^https:\/\/api\.zeta-ai\.io\/v\d+\/(rooms|plots)\/([^/?#]+)(\/[^?#]*)?/;
  const ANY_API = /^https:\/\/api\.zeta-ai\.io(\/[^?#]*)/;
  const MODE_KEY = /unlimit|safe|adult|mature|nsfw|verif|rating|exposure|label|mode$/i;
  const originalFetch = window.fetch;

  function post(type, id, data) {
    window.postMessage({ from: "character-time", type, id, data }, location.origin);
  }

  // 응답 어디에 있든 메시지처럼 생긴 것(id와 contents가 있는 것)을 모은다.
  function findMessages(value, found = []) {
    if (!value || typeof value !== "object") return found;
    if (typeof value.id === "string" && Array.isArray(value.contents)) {
      found.push(value);
      return found;
    }
    for (const child of Object.values(value)) findMessages(child, found);
    return found;
  }

  // 새 답변은 조각조각 온다. 완성본(CHAT_COMPLETE)만 고른다.
  function readStream(text) {
    const messages = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      try {
        const event = JSON.parse(line.slice(5));
        if (event.event === "CHAT_COMPLETE") findMessages(event, messages);
      } catch {
        // JSON이 아닌 줄은 무시한다.
      }
    }
    return messages;
  }

  // 언리밋 여부를 알려 주는 항목을 찾기 위한 점검용. 이름이 MODE_KEY와 비슷한 항목만 모은다.
  // 참/거짓, 숫자, 짧은 영문 값만 담고 글이나 목록은 건드리지 않는다.
  function findModeSignals(value, path = "", found = {}) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return found;
    for (const [key, child] of Object.entries(value)) {
      const name = path ? `${path}.${key}` : key;
      const isShort = ["boolean", "number"].includes(typeof child) || /^[\w-]{1,24}$/.test(child);
      if (child !== null && typeof child === "object") findModeSignals(child, name, found);
      else if (MODE_KEY.test(key) && (child === null || isShort)) found[name] = child;
    }
    return found;
  }

  function postSignals(label, data) {
    const signals = findModeSignals(data);
    if (Object.keys(signals).length) post("signals", label, signals);
  }

  async function inspect(response, method, path, body) {
    // 주소 속 ID는 지운다. (/v1/rooms/abc-123 → /v1/rooms/:id)
    const label = `${method} ${path.replace(/\/[^/]*\d[^/]{5,}/g, "/:id")}`;
    if (typeof body === "string" && body.startsWith("{")) postSignals(`${label} (보낸 값)`, JSON.parse(body));
    const type = response.headers.get("content-type") || "";
    if (response.ok && type.includes("json")) postSignals(label, await response.json());
  }

  async function read(response, kind, id, path) {
    if (!response.ok) return;
    const type = response.headers.get("content-type") || "";

    if (type.includes("event-stream")) {
      post("messages", id, readStream(await response.text()));
    } else if (type.includes("json")) {
      const data = await response.json();
      if (kind === "plots" && !path) post("plot", id, data);
      if (kind === "rooms" && !path) post("room", id, data);
      if (kind === "rooms" && path === "/messages") post("messages", id, findMessages(data));
    }
  }

  window.fetch = function (...args) {
    const promise = originalFetch.apply(this, args);
    const url = args[0] instanceof Request ? args[0].url : String(args[0]);
    const match = url.match(API);
    if (match) {
      const [, kind, id, path] = match;
      // clone()은 사본을 만든다. 우리가 실패해도 제타는 원본을 그대로 쓴다.
      promise.then((response) => read(response.clone(), kind, id, path)).catch(() => {});
    }
    // 답변을 받기 시작한 때와 끝난 때를 알린다. 화면 모양이 바뀌어도 믿을 수 있는 신호다.
    if (match && match[3] === "/messages/stream") {
      post("replyStart", match[2]);
      promise
        .then((response) => response.clone().text())
        .catch(() => {})
        .then(() => post("replyEnd", match[2]));
    }
    const api = url.match(ANY_API);
    if (api) {
      const method = args[1]?.method || "GET";
      promise.then((response) => inspect(response.clone(), method, api[1], args[1]?.body)).catch(() => {});
    }
    return promise;
  };
})();
