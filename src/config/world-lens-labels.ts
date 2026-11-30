export const WORLD_LENS_LABELS: Record<string, { name: string; direction: string; unit: string; method: string }> = {
  pressure: { name: '정책 압박', direction: '높을수록 관측된 압박이 큼', unit: '점', method: '최근 7일간 확인된 수신 제재·관세 영향선의 강도를 합산합니다.' },
  conflict: { name: '분쟁', direction: '높을수록 기록된 사망자가 많음', unit: '명', method: 'UCDP 자료의 최신 사건일까지 12개월 동안 발생국별 사망자 최선 추정치를 합산합니다. 완전한 집계에서 사망 기록이 없으면 0명입니다.' },
  growth: { name: '경제 성장', direction: '높을수록 성장률이 높음', unit: '%', method: 'IMF WEO 최신판의 직전 연도 실질 GDP 성장률입니다.' },
  cycle: { name: '경기 국면', direction: '높을수록 장기 추세보다 강함', unit: '지수', method: 'OECD 경기선행지수 최신 월별 수준입니다. 원시값 100은 장기 추세를 뜻합니다.' },
  inflation: { name: '소비자물가', direction: '높을수록 물가 상승률이 높음', unit: '%', method: '최근 120일 이내에 발표된 IMF 국가별 소비자물가지수를 1년 전 같은 달과 비교합니다.' },
  debt: { name: '정부 부채', direction: '높을수록 GDP 대비 부채가 많음', unit: '% GDP', method: 'IMF WEO 최신판의 직전 연도 일반정부 총부채를 GDP로 나눈 비율입니다.' },
  trade: { name: '무역 개방도', direction: '높을수록 GDP 대비 교역이 많음', unit: '% GDP', method: '최근 완료된 3개 연도 중 세계은행에 보고된 최신 상품·서비스 수출입 합계를 GDP로 나눈 비율입니다.' },
  'fuel-imports': { name: '연료 수입', direction: '높을수록 상품 수입에서 연료 비중이 큼', unit: '%', method: '최근 완료된 3개 연도 중 세계은행에 보고된 최신 상품 수입액 대비 연료 비중입니다.' },
  displacement: { name: '해외 난민', direction: '높을수록 해외 난민 수가 많음', unit: '명', method: 'UNHCR 연말 해외 난민을 출신국별로 집계합니다. 국내 실향민과 난민 신청자는 집계 범위 밖입니다.' },
  gpr: { name: '지정학 위험', direction: '높을수록 지정학 위험 보도가 많음', unit: '지수', method: 'Caldara·Iacoviello의 월별 국가별 지정학 위험 보도 지수입니다.' },
};

export const LENS_SCENARIO_LABELS: Record<string, string> = {
  'hormuz-tanker-blockade': '호르무즈 해협 봉쇄',
  'taiwan-strait-full-closure': '대만 해협 전면 봉쇄',
  'suez-bab-simultaneous': '수에즈·바브엘만데브 동시 차질',
  'panama-drought-50pct': '파나마 운하 가뭄 감축',
  'russia-baltic-grain-suspension': '흑해·발트 곡물 중단',
  'us-tariff-escalation-electronics': '미국 전자제품 관세 인상',
};
