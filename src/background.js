// 채팅창(iframe)의 부탁을 받아 처리하는 곳.
// API 키는 여기서만 읽는다. 제타 페이지 안에서 도는 코드에는 넘기지 않는다.
import { askClaude } from "./ai.js";
import { addCost } from "./cost.js";

chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// 키를 넣고, 전송에 동의하고, 켜 둔 상태일 때만 AI를 쓴다.
async function getApiKey() {
  const { apiKey, agreed, enabled } = await chrome.storage.local.get(["apiKey", "agreed", "enabled"]);
  return agreed && enabled ? apiKey || "" : "";
}

const handlers = {
  // 같은 탭의 바깥 페이지(frameId 0, room.js)에 물어보고 답을 전한다.
  getStatus: async (message, tabId) => {
    const status = await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    return { ...status, usesAi: Boolean(await getApiKey()) };
  },
  getRoomInfo: (message, tabId) => chrome.tabs.sendMessage(tabId, message, { frameId: 0 }),

  getSignals: (message, tabId) => chrome.tabs.sendMessage(tabId, message, { frameId: 0 }),

  // 채팅창은 "chat:"으로 시작하는 칸만 읽고 쓸 수 있다. (API 키 칸은 볼 수 없다)
  load: async ({ key }) => (await chrome.storage.local.get(`chat:${key}`))[`chat:${key}`],
  save: ({ key, value }) => chrome.storage.local.set({ [`chat:${key}`]: value }),

  makePlan: async ({ input }) => {
    const apiKey = await getApiKey();
    if (!apiKey) throw new Error("설정에서 API 키를 확인해 주세요");
    return askClaude(apiKey, input, (usage) => addCost(usage, input.click));
  },
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message.type];
  if (!handler || !sender.tab) return false;

  Promise.resolve()
    .then(() => handler(message, sender.tab.id))
    .then((result) => sendResponse({ result }))
    .catch((error) => sendResponse({ error: error.message }));
  return true; // "답은 조금 뒤에 준다"는 뜻
});
