// [채팅창] 계획과 진행 단계. 화면을 전혀 모르는 순수한 계산만 둔다.
//
// 계획의 모양: { goal: "목표", steps: [남은 단계들] } (예시 계획에는 demo: true가 붙는다)
// 단계의 모양: { actor: "행동하는 캐릭터의 이름", label: "버튼에 보일 글", line: "제타에 보낼 지문" }
const Plan = (() => {
  // AI 없이 체험할 때 쓰는 예시. {이름}은 캐릭터 이름으로 바뀐다.
  // 대화를 읽지 않으므로, 함께 있는 장면이나 어떤 장르에서 시작해도 무난한 내용으로 둔다.
  const DEMO_STEPS = [
    { label: "자리를 정리하고 돌아서기", line: "{이름} 자리를 정리하고 그곳을 떠나, 혼자 길을 걷는다." },
    { label: "혼자 오늘을 되짚어 보기", line: "혼자가 된 {이름} 오늘 있었던 일을 하나씩 되짚어 본다." },
    { label: "망설이다 다시 찾아가기", line: "한참을 망설이던 {이름} 발걸음을 돌려 다시 찾아간다." },
  ];

  // 캐릭터가 혼자가 됐을지도 모르는 단서. 하나라도 있으면 AI에게 판단을 맡긴다.
  // 넓게 잡아도 괜찮다. 최종 판단은 AI가 하고, 여기서는 확실히 아닌 것만 거른다.
  const ALONE_CLUES =
    /헤어|떠나|떠났|떠난|나간|나갔|나가|간다|갈게|들어가|잘 가|조심히|잘게|푹 자|자러|현관|닫히|닫혔|돌아가|돌아갔|돌아서|돌아섰|멀어|집으로|귀가|잠들|잠든|잠이|혼자|홀로|배웅|작별|잘 자|내일 봐|다음에 봐|뒷모습|사라졌|끊었|끊겼|문이 닫|문을 닫|남겨진|그 시각|한편|연락|통화|전화|답장|메시지|문자|카톡|내려놓/;

  // 받침이 있으면 "은", 없으면 "는"을 붙인다. (유진 → 유진은, 유나 → 유나는)
  function addParticle(name) {
    const code = name.charCodeAt(name.length - 1) - 0xac00; // 0xac00 = '가'
    const isHangul = code >= 0 && code < 11172;
    return name + (isHangul && code % 28 !== 0 ? "은" : "는");
  }

  function makeDemo(characterName) {
    const subject = addParticle(characterName || "그");
    return {
      demo: true,
      goal: "다시 찾아가기",
      steps: DEMO_STEPS.map(({ label, line }) => ({ actor: characterName || "", label, line: line.replace("{이름}", subject) })),
    };
  }

  // 유저가 할 일로 오해하지 않게 버튼 맨 앞에 캐릭터 이름을 붙인다. 이름을 모르면 행동만 보여 준다.
  const makeTitle = ({ actor, label }) => (actor ? `${actor}: ${label}` : label);
  // 관계가 끝난 것 같을 때 처음 띄우는 버튼의 글. 여기서 마칠지 더 볼지는 유저가 정한다.
  const makeOffer = ({ actor }) => (actor ? `${actor}의 남은 이야기 보기` : "남은 이야기 보기");
  // 이름이 비어 있는 단계에는 작품의 첫 번째 캐릭터 이름을 넣는다.
  const fillActor = (plan, name) => ({
    ...plan,
    steps: plan.steps.map((step) => ({ ...step, actor: step.actor?.trim() || name || "" })),
  });

  const mayBeAlone = (text) => ALONE_CLUES.test(text);
  const isLastStep = (plan) => plan.steps.length === 1;
  const completeStep = (plan) => (isLastStep(plan) ? null : { ...plan, steps: plan.steps.slice(1) });
  const skipToLast = (plan) => ({ ...plan, steps: plan.steps.slice(-1) });

  // 두 글이 얼마나 비슷한지 0~1로 센다. 두 글자씩 잘라서 겹치는 비율을 본다.
  function similarity(a, b) {
    const cut = (text) => {
      const letters = text.replace(/[^가-힣a-zA-Z0-9]/g, "");
      return new Set([...letters].slice(1).map((letter, i) => letters[i] + letter));
    };
    const [first, second] = [cut(a), cut(b)];
    const shared = [...first].filter((pair) => second.has(pair)).length;
    return (2 * shared) / (first.size + second.size || 1);
  }

  // 이미 보낸 단계(done)와 거의 같은 단계를 뺀다. AI가 같은 버튼을 또 만들어도 여기서 걸린다.
  function dropDone(steps, done) {
    const isSame = (a, b) => similarity(a.label, b.label) > 0.6 || similarity(a.line, b.line) > 0.6;
    return steps.filter((step) => !done.some((old) => isSame(step, old)));
  }

  // 기다리기, 쳐다보기처럼 제자리에서 맴도는 단계와, AI가 없어도 된다고 답한 단계(needed: false)를 뺀다. 유저와 이어지는 마지막 단계는 남긴다.
  const IDLE_LABEL = /기다리기|흘끗|힐끗|바라보기|쳐다보기|올려다보기|노려보기|확인하기|한 번 더|다시/;
  const isIdle = (step) => step.needed === false || IDLE_LABEL.test(step.label);
  const dropIdle = (steps) => steps.filter((step, i) => i === steps.length - 1 || !isIdle(step));

  // 단계가 max개를 넘으면 앞에서부터 남기고, 목표에 닿는 마지막 단계는 꼭 넣는다.
  const limitSteps = (steps, max) => (max && steps.length > max ? [...steps.slice(0, max - 1), steps.at(-1)] : steps);

  return { limitSteps, makeTitle, makeOffer, fillActor, dropIdle, dropDone, makeDemo, mayBeAlone, isLastStep, completeStep, skipToLast };
})();
