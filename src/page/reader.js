// [바깥 페이지] 제타가 서버에서 받는 응답의 사본을 읽어 room.js에 넘긴다.
// 새 요청을 보내지 않고, 로그인 토큰이나 쿠키도 읽지 않는다.
(() => {
  const API = /^https:\/\/api\.zeta-ai\.io\/v\d+\/(rooms|plots)\/([^/?#]+)(\/[^?#]*)?/;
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
    return promise;
  };
})();
