// 우체부 역할. 채팅창(iframe)이 "방 정보 줘"라고 물으면
// 같은 탭의 바깥 페이지(frameId 0, room.js)에 전달하고 답을 돌려준다.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== "getRoomInfo" || !sender.tab) return false;

  chrome.tabs
    .sendMessage(sender.tab.id, message, { frameId: 0 })
    .then(sendResponse, () => sendResponse(null));

  return true; // "답은 조금 뒤에 준다"는 뜻
});
