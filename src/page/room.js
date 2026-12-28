// [바깥 페이지] reader.js가 넘긴 데이터를 방별로 기억하고, 채팅창이 물으면 답한다.
// 지금은 메모리에만 둔다. 새로고침하면 비워지고 제타가 다시 받을 때 채워진다.
(() => {
  const rooms = {}; // { 방ID: { plot, messages } }
  const plots = {}; // { 플롯ID: 플롯 }
  let currentRoomId = null;

  function getRoom(id) {
    if (!rooms[id]) rooms[id] = { plot: null, messages: new Map() };
    return rooms[id];
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.from !== "character-time") return;
    const { type, id, data } = event.data;

    if (type === "plot") {
      plots[id] = data;
      return;
    }
    currentRoomId = id;
    if (type === "room") getRoom(id).plot = data.plot || null;
    if (type === "messages") {
      for (const message of data) getRoom(id).messages.set(message.id, message);
    }
  });

  // 메시지 하나를 "이름: 글" 형태의 문자열로 바꾼다.
  function toText(message) {
    return message.contents
      .filter((content) => content.text)
      .map((content) => (content.speakerName ? `${content.speakerName}: ` : "") + content.text)
      .join("\n");
  }

  function toTime(message) {
    return new Date(message.messageTime).getTime() || 0;
  }

  function makeRoomInfo() {
    const room = rooms[currentRoomId];
    if (!room) return null;

    const plot = { ...room.plot, ...plots[room.plot?.id] };
    const characters = plot.characters || [];
    const messages = [...room.messages.values()].sort((a, b) => toTime(a) - toTime(b));

    return {
      title: plot.name || "",
      characters: characters.map((character) => character.name),
      hasDescription: characters.some((character) => character.description) || Boolean(plot.about),
      plotFields: Object.keys(plot), // 어떤 항목이 오는지 확인하는 용도
      messages: messages.map(toText).filter(Boolean),
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "getRoomInfo") sendResponse(makeRoomInfo());
  });
})();
