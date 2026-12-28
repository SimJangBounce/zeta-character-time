// [채팅창] 계획과 진행 단계. 화면을 전혀 모르는 순수한 계산만 둔다.
//
// 계획의 모양: { goal: "목표", steps: [남은 단계들] } (예시 계획에는 demo: true가 붙는다)
// 단계의 모양: { label: "버튼에 보일 글", line: "제타에 보낼 지문" }
const Plan = (() => {
  // AI 없이 체험할 때 쓰는 예시. {이름}은 캐릭터 이름으로 바뀐다.
  const DEMO_STEPS = [
    { label: "운전해서 집에 도착하기", line: "{이름} 혼자 차를 몰아 집으로 돌아간다." },
    { label: "씻고 침대에 눕기", line: "집에 도착한 {이름} 씻고 나와 침대에 눕는다." },
    { label: "잠들기 전, 휴대폰을 들기", line: "잠들기 전, {이름} 휴대폰을 들어 연락을 한다." },
  ];

  // 캐릭터가 혼자가 됐을지도 모르는 단서. 하나라도 있으면 AI에게 판단을 맡긴다.
  // 넓게 잡아도 괜찮다. 최종 판단은 AI가 하고, 여기서는 확실히 아닌 것만 거른다.
  const ALONE_CLUES =
    /헤어|떠나|떠났|돌아가|돌아갔|돌아서|돌아섰|멀어|집으로|귀가|잠들|잠든|잠이|혼자|홀로|배웅|작별|잘 자|내일 봐|다음에 봐|뒷모습|사라졌|끊었|끊겼|문이 닫|문을 닫|남겨진|그 시각|한편/;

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
      goal: "잠들기 전 연락하기",
      steps: DEMO_STEPS.map(({ label, line }) => ({ label, line: line.replace("{이름}", subject) })),
    };
  }

  const mayBeAlone = (text) => ALONE_CLUES.test(text);
  const isLastStep = (plan) => plan.steps.length === 1;
  const completeStep = (plan) => (isLastStep(plan) ? null : { ...plan, steps: plan.steps.slice(1) });
  const skipToLast = (plan) => ({ ...plan, steps: plan.steps.slice(-1) });

  return { makeDemo, mayBeAlone, isLastStep, completeStep, skipToLast };
})();
