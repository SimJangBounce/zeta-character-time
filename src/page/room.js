// [바깥 페이지] reader.js가 넘긴 데이터를 방별로 기억하고, 채팅창이 물으면 답한다.
// 메모리에만 둔다. 새로고침하면 비워지고 제타가 다시 받을 때 채워진다.
(() => {
  const MAX_PROFILE = 6000;

  const rooms = {}; // { 방ID: { plot, messages } }
  const plots = {}; // { 플롯ID: 플롯 }
  const signals = {}; // 점검용: 언리밋 여부와 관련 있어 보이는 항목들
  const reply = { writing: false, finished: 0 }; // 답변을 받는 중인지, 지금까지 몇 번 끝났는지
  let lastRoomId = null;

  function getRoom(id) {
    if (!rooms[id]) rooms[id] = { plot: null, messages: new Map() };
    return rooms[id];
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.from !== "character-time") return;
    const { type, id, data } = event.data;

    if (type === "replyStart") reply.writing = true;
    if (type === "replyEnd") {
      reply.writing = false;
      reply.finished += 1;
    }
    if (type === "signals") {
      signals[id] = data;
      return;
    }
    if (type === "plot") {
      plots[id] = data;
      return;
    }
    lastRoomId = id;
    if (type === "room") getRoom(id).plot = data.plot || null;
    if (type === "messages") {
      for (const message of data) getRoom(id).messages.set(message.id, message);
    }
  });

  // 주소에 방 ID가 있으면 그것을 믿고, 없으면 마지막으로 데이터를 받은 방으로 본다.
  function getRoomId() {
    return Object.keys(rooms).find((id) => location.href.includes(id)) || lastRoomId;
  }

  // 메시지 하나를 "이름: 글" 형태의 문자열로 바꾼다.
  function toText(message) {
    const isUser = message.sender?.type === "USER";
    return message.contents
      .filter((content) => content.text)
      .map((content) => `${isUser ? "유저" : content.speakerName || "내레이터"}: ${content.text}`)
      .join("\n");
  }

  function toTime(message) {
    return new Date(message.messageTime).getTime() || 0;
  }

  // 캐릭터 설명과 작품 소개를 한 덩어리의 글로 모은다. 플롯마다 있는 항목이 다르다.
  function makeProfile(plot) {
    const characters = [...(plot.characters || []), ...(plot.about?.characters || [])];
    const lines = characters
      .filter((character) => character.description)
      .map((character) => `${character.name}: ${character.description}`);
    if (typeof plot.about?.contents === "string") lines.push(plot.about.contents);
    return [...new Set(lines)].join("\n").slice(0, MAX_PROFILE);
  }

  // 제타의 대화 범위는 이용자의 연령에 따라 달라진다. 성인 기준이 적용되는 유저일 때만 참이어야 한다.
  // 어떤 항목으로 알 수 있는지 아직 확인하지 못해서 항상 세이프로 본다.
  function isUnlimited() {
    return false;
  }

  function makeRoomInfo() {
    const room = rooms[getRoomId()];
    if (!room) return null;

    const plot = { ...room.plot, ...plots[room.plot?.id] };
    const messages = [...room.messages.values()].sort((a, b) => toTime(a) - toTime(b));
    return {
      title: plot.name || "",
      characters: (plot.characters || []).map((character) => character.name),
      profile: makeProfile(plot),
      unlimited: isUnlimited(),
      plotFields: Object.keys(plot), // 어떤 항목이 오는지 확인하는 용도
      messages: messages.map(toText).filter(Boolean),
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "getStatus") sendResponse({ roomId: getRoomId(), ...reply });
    if (message.type === "getSignals") sendResponse(signals);
    if (message.type === "getRoomInfo") sendResponse(makeRoomInfo());
  });
})();
