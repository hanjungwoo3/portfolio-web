// 데스크톱 v2 fetch_us_indices_with_futures 의 pairs 리스트 그대로 이식
// + ETFS_BY_SECTOR 매핑 그대로

export type Tier = "T0" | "T1" | "T2";

export interface Pair {
  symbol: string;       // Yahoo 심볼 (^GSPC, NVDA, KRW=X 등)
  name: string;         // 표시명
  desc: string;         // 부가 설명
  future?: string;      // 대응 선물 심볼 (있으면)
  tier: Tier;
  sector: string;
  direction: "direct" | "inverse" | "neutral";
  // 토스 미국 종목 코드 — 24시간 ECN Overnight 가격 추적용 (Yahoo postMarketPrice 보다 최신)
  tossUsCode?: string;
  // 한국 **개별주**('6자리.KS') — ETF 가 아니다. 카드의 'ETF' 책갈피(구성종목 모달)를 달지 않는다.
  //   코스닥 종목도 '.KS' 로 둔다 — 시세(토스)·차트(토스 일봉) 모두 코드만 보고, 야후를 안 쓴다.
  krStock?: boolean;
}

// ⚠️ 이 맵은 **어디서도 참조하지 않는다**(2026-09-30 확인). 실제 시세 코드는
//   api.ts 의 TOSS_US_STOCK_CODE 다 — 새 미국 종목은 거기에 넣어야 한다(SCHD 흐림 사고 참고).
// Yahoo 심볼 → 토스 미국 종목 코드 매핑 (24시간 가격용)
export const TOSS_US_CODE: Record<string, string> = {
  "ANT":  "NAS2611011001",   // 앤트로픽 (2026-11 나스닥 상장, 토스 검색 실측)
  "MU":   "US19890516001",
  "NVDA": "US19990122001",
  "AMAT": "US19721012001",
  "LRCX": "US19840504001",
  "ASML": "US19950315001",
  "QCOM": "US19911213001",
};

export const US_PAIRS: Pair[] = [
  // Tier 0: 핵심 대시보드 — 데스크탑은 UsMarketTab T0_SECTIONS(한국시장 영향 관계) 기준으로 그룹 표시
  // 행 1 — 한국 지수 (맨 위)
  { symbol: "^KS11",    name: "KOSPI",       desc: "코스피 종합 지수", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^KS200N",  name: "코스피200 야간선물", desc: "yasun.gg · 18:00~05:00 KST", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "069500.KS", name: "KODEX 200",  desc: "KOSPI 200 추종 ETF — 실물 매매 가능", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "252650.KS", name: "KODEX 200동일가중", desc: "코스피200 200종목 같은 비중(삼성·하이닉스도 0.5%) — KODEX 200 보다 약하면 반도체 두 종목만 오르는 장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "229200.KS", name: "KODEX 코스닥150", desc: "코스닥150 추종 ETF — 실물 매매 가능", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^KQ11",    name: "KOSDAQ",      desc: "코스닥 종합 지수", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^KQ150N",  name: "코스닥150 야간선물", desc: "yasun.gg · 18:00~05:00 KST", tier: "T0", sector: "dashboard", direction: "direct" },
  // 행 2 — 환율 + 매크로 + 외국인 투심 + 공포
  { symbol: "KRW=X",    name: "달러환율",     desc: "USD/KRW 원달러 환율 — 수출주·외국인 수급", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "JPYKRW=X", name: "엔화환율",     desc: "JPY/KRW 100엔당 원 — 오르면 엔 강세(엔캐리 청산 위험) 또는 원화 약세. 둘 다 한국 증시엔 악재", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "DX-Y.NYB", name: "달러 인덱스",  desc: "DXY — 6개 통화 대비 달러 강도", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "^US2Y",    name: "미국 2Y",     desc: "미 2년 국채금리 — Fed 정책금리 기대. 10Y 보다 높으면(역전) 침체 신호", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "^TNX",     name: "미국 10Y",    desc: "미 10년 국채금리 — 외국인 수급·성장주 할인율·시장 벤치마크", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "^TYX",     name: "미국 30Y",    desc: "미 30년 국채금리 — 장기 인플레·재정 우려. 10Y 보다 가파르게 오르면(스티프닝) 재정·수급 부담 신호", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "EWY",      name: "EWY",         desc: "MSCI Korea — 외국인 투심", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "KORU",     name: "KORU(3x한국)", desc: "Direxion Daily South Korea Bull 3X — MSCI 한국 3배 레버리지(EWY×3). 한국 증시 선행·외국인 투심 증폭 게이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^VIX",     name: "VIX",         desc: "공포지수 — 20↑ 경계, 30↑ 공포", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "^TIPS10",  name: "미국 10Y 실질", desc: "2%↑ 부담, 2.5%↑ 위험 — 10년 물가연동국채(TIPS) 실질금리. 성장주·금에 부담, 급등 속도가 더 중요. CNBC", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "^MOVE",    name: "MOVE",        desc: "채권 공포지수 — 미 국채 변동성. 100↑ 경계, 120↑ 불안", tier: "T0", sector: "dashboard", direction: "inverse" },
  // CNN 공포·탐욕 — 가상 심볼(api.ts fetchCnnFgIndex). 탐욕(↑)이 위험선호라 direct. 0~25 극공포·75~100 극탐욕
  { symbol: "CNNFG",    name: "공포·탐욕",    desc: "CNN Fear & Greed — 미국 투자심리 0~100 (25↓ 극공포·45↓ 공포·55↑ 탐욕·75↑ 극탐욕). 극단은 역발상 신호. CNN", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "HYSPREAD", name: "하이일드 스프레드", desc: "미국 하이일드(투기등급) 회사채 금리 − 국채 금리(ICE BofA OAS, FRED). 오르면 신용 경계 = 위험 회피. 3%대 안심 · 5%↑ 경계 · 8%↑ 위기. 일별·하루 늦음", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "VKOSPI",   name: "V-KOSPI",     desc: "코스피200 변동성지수 — 한국 공포지수 (20↑ 경계, 30↑ 공포). CNBC", tier: "T0", sector: "dashboard", direction: "inverse" },
  // 행 2 — 원자재 + 위험자산
  //   색은 '한국 주가에 유리한가' 기준(사용자 결정 2026-10-08): 원자재 수입국이라 유가·가스·곡물 상승은 원가·물가 부담,
  //   금·은 상승은 안전자산 선호 → inverse(내리면 빨강). 구리만 경기 선행이라 direct.
  { symbol: "GC=F",     name: "금",          desc: "Gold — 안전자산 / risk-off 지표", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "SI=F",     name: "은",          desc: "Silver — 산업금속 + 안전자산 양성격", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "HG=F",     name: "구리",        desc: "Dr. Copper — 글로벌 경기 선행지표", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CL=F",     name: "WTI 원유",    desc: "국제 유가(미국 서부텍사스산) — 정유·에너지·인플레", tier: "T0", sector: "dashboard", direction: "inverse" },
  // 브렌트는 토스 원자재 목록에 없다(실측: GC/SI/CL/NG/HG/W 6종뿐) → 토스 코드 없이 야후로만 받는다.
  //   유럽·중동·아시아 도입 원유의 기준이라 국내 정유주는 WTI 보다 이쪽에 더 붙는다.
  { symbol: "BZ=F",     name: "브렌트유",     desc: "국제 유가(북해) — 국내 정유·항공 원가의 기준", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "NG=F",     name: "천연가스",     desc: "헨리허브 — LNG·발전·난방·화학", tier: "T0", sector: "dashboard", direction: "inverse" },
  // 메모리 현물가 — 머니랜드 DRAM 대시보드(api.ts MEM_SERIES). 오르면 메모리 업황 개선 → 삼성·하이닉스에 우호 = direct
  { symbol: "DRAMIDX=ML", name: "DRAM 현물지수", desc: "DRAM 현물가 종합 지수(2025-06-23 = 100 기준 환산값) — 메모리 업황 체온계. 머니랜드(원 출처 DRAMeXchange)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "DDR5=ML",  name: "DDR5 16Gb",   desc: "DDR5 16Gb 칩 현물 평균가(USD) — 현행 주력 DRAM, 매일 갱신", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "DDR4=ML",  name: "DDR4 8Gb",    desc: "DDR4 8Gb 칩 현물 평균가(USD) — 구형 DRAM(단종 쇼티지), 매일 갱신", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "RDIMM=ML", name: "서버 RDIMM",  desc: "DDR5 RDIMM 32GB 서버 모듈 현물가(USD) — AI·서버 수요, 주 1회 갱신", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GDDR6=ML", name: "GDDR6 8Gb",   desc: "GDDR6 8Gb 그래픽 메모리 현물가(USD) — GPU 수요, 주 1회 갱신", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NAND=ML",  name: "NAND 웨이퍼", desc: "NAND 512Gb TLC 웨이퍼 현물가(USD) — 낸드 업황, 주 1회 갱신", tier: "T0", sector: "dashboard", direction: "direct" },
  // 리튬·니켈 — 시나 금융 가상 심볼(api.ts SINA_METALS). 오르면 국내 양극재 판가↑ → 2차전지에 우호 = direct
  { symbol: "ZW=F",     name: "밀",          desc: "시카고 소맥 선물 — 사료·식품 원가. 토스 원자재에 같이 온다", tier: "T0", sector: "dashboard", direction: "inverse" },
  // 암호화폐 — 토스가 **원화(VWAP.KRW-*)** 로 준다. 심볼은 야후식(-USD)이지만 값은 원이다.
  { symbol: "BTC-USD",  name: "비트코인",    desc: "위험자산 — 한국 IT/플랫폼 상관", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ETH-USD",  name: "이더리움",    desc: "알트 대장 — 스테이블·디파이 기반. BTC 보다 위험선호에 민감", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "XRP-USD",  name: "리플",        desc: "국내 거래 비중이 큰 코인 — 개인 위험선호의 온도계", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SOL-USD",  name: "솔라나",      desc: "고성능 체인 — 알트 랠리의 선행 지표로 자주 쓰인다", tier: "T0", sector: "dashboard", direction: "direct" },
  // 한국 국고채 금리 — 토스 채권 카테고리(KR1BENCH*). 미 국채와 나란히 봐야 금리차가 읽힌다.
  { symbol: "^KR2Y",    name: "한국 2Y",     desc: "국고채 2년 — 기준금리 기대. 미 2Y 와의 차이가 환율 압력", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "^KR10Y",   name: "한국 10Y",    desc: "국고채 10년 — 성장·물가 기대. 은행·보험 수익성", tier: "T0", sector: "dashboard", direction: "inverse" },
  { symbol: "^KR30Y",   name: "한국 30Y",    desc: "국고채 30년 — 초장기 수요(보험·연기금)", tier: "T0", sector: "dashboard", direction: "inverse" },
  // 행 3 — 미국 지수 + 야간 선물 + 닛케이 + 반도체 (필반·필반선물)
  // 미국 전체 시장 지수 — 대표 3대(나스닥·S&P·다우)보다 넓은 커버리지.
  //   윌셔5000 은 야후 장중 갱신이 죽어 있어 뺐다(dashboardGroups 주석 참고).
  { symbol: "^RUA",     name: "러셀3000",    desc: "Russell 3000 — 미국 시총 ~98% 커버(대형+중소형 전체)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^NYA",     name: "NYSE종합",    desc: "NYSE Composite — NYSE 상장 전체 종목 시가총액 가중", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^IXIC",    name: "나스닥",      desc: "미국 기술주 전체", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^NDX",     name: "나스닥100",   desc: "나스닥 대형 비금융 100종목 — 빅테크 중심", tier: "T0", sector: "dashboard", direction: "direct" },   // 사용자 2026-12-18 "나스닥100 도 지수창에"
  { symbol: "NQ=F",     name: "나스닥(선물)",  desc: "미장 외 흐름 — 다음 한국장 영향 (24h)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^GSPC",    name: "S&P 500",     desc: "미국 대형주 — 글로벌 리스크 온/오프", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "RSP",      name: "S&P 500 동일가중", desc: "RSP — 500종목 같은 비중. S&P 보다 약하면 빅테크만 오르는 장(시장 폭 좁음)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ES=F",     name: "S&P 500(선물)", desc: "미장 외 흐름 — 다음 한국장 영향 (24h)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^DJI",     name: "다우존스",     desc: "다우 30 산업평균 — 미국 대형 우량주", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "RTY=F",    name: "러셀2000(선물)", desc: "E-mini Russell 2000 선물 — 미국 소형주 야간 흐름 (24h)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^SOX",     name: "필라델피아반도체", desc: "미국 반도체 30개사 평균 지수", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SOX=F",    name: "필라델피아반도체(선물)", desc: "야간 24시간 거래 — 다음 정규장 가격 미리 가늠", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "MU",       name: "마이크론",     desc: "Micron — 미국 메모리 반도체 (삼성·하이닉스 직접 경쟁사·메모리 사이클 가늠자)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NVDA",     name: "엔비디아",     desc: "Nvidia — AI 수요 대표주. MU 와 동행이면 메모리 사이클 동조화 신호", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SNDK",     name: "샌디스크",     desc: "SanDisk — NAND 플래시/SSD (WD 에서 분사, 2025 상장). 삼성·하이닉스 NAND 메모리 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SKHY",     name: "SK하이닉스(ADR)", desc: "SK Hynix ADR(나스닥 상장, 2026) — 삼성과 함께 메모리·HBM 대표. 원화 시세는 토스", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "STX",      name: "씨게이트",     desc: "Seagate — HDD·니어라인 스토리지. AI 데이터센터 대용량 저장수요 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "DRAM",     name: "DRAM ETF",    desc: "Roundhill Memory ETF(AMEX) — 메모리 반도체 바스켓(마이크론·삼성·하이닉스 등 메모리 사이클)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "AMAT",     name: "어플라이드머티리얼즈", desc: "반도체 식각·증착 장비 회사 — AI 메모리 생산 설비 투자 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LRCX",     name: "램리서치",     desc: "Lam Research — 식각·증착 장비. HBM 핵심 공정", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ASML",     name: "ASML",        desc: "EUV 노광 독점 — 첨단 반도체 공정 필수", tier: "T0", sector: "dashboard", direction: "direct" },
  // AI 인프라 주도주 — 각 테마에서 수익률·거래대금 1위(2026-09-30 실측). AI 데이터센터 투자 흐름의 가늠자.
  { symbol: "BE",       name: "블룸에너지",   desc: "Bloom Energy — 데이터센터 현장 발전(연료전지). 전력 테마 주도주(1년 +300%, 거래대금 테마 1위)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LITE",     name: "루멘텀",       desc: "Lumentum — 광트랜시버·레이저. 광통신 테마 주도주(1년 +490%, 거래대금 테마 1위)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NBIS",     name: "네비우스",     desc: "Nebius — GPU 클라우드(네오클라우드). AI 데이터센터 주도주(1년 +117%, 코어위브 -29%)", tier: "T0", sector: "dashboard", direction: "direct" },
  // AI 순환매 대장주 — 간밤 미국 수익률이 한국 해당 단계의 다음 날 수익률과 가장 붙는 종목.
  { symbol: "ONTO",     name: "온투",         desc: "Onto Innovation — 후공정·첨단패키징 검사계측. 한국 후공정 소부장(한미반도체·ISC·테크윙) 다음 날 상관 +0.32", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "PWR",      name: "콴타서비스",   desc: "Quanta Services — 미국 송전망 공사 1위. 한국 전력기기(HD현대일렉트릭·LS일렉트릭·효성중공업) 다음 날 상관 +0.35", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CCJ",      name: "카메코",       desc: "Cameco — 우라늄 채굴·연료. 한국 원자력(두산에너빌리티·한전기술) 다음 날 상관 +0.34", tier: "T0", sector: "dashboard", direction: "direct" },
  // AI 순환매 — 한국 단계별 종목(개별주). 지수 카드와 **같은 카드**로 그리려고 등록한다.
  //   시세는 토스 배치(.KS 한 콜에 합류), 차트는 토스 일봉(fetchDashboardChart) — 추가 호출 거의 없음.
  { symbol: "005930.KS", name: "삼성전자", desc: "메모리·파운드리·스마트폰", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000660.KS", name: "SK하이닉스", desc: "HBM·D램·낸드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "396500.KS", name: "TIGER 반도체TOP10", desc: "국내 반도체 상위 10종 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "091160.KS", name: "KODEX 반도체", desc: "국내 반도체 업종 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "091230.KS", name: "TIGER 반도체", desc: "국내 반도체 업종 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "475300.KS", name: "SOL 반도체전공정", desc: "증착·식각·세정 장비 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "471990.KS", name: "KODEX AI반도체핵심장비", desc: "HBM·AI 반도체 장비 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "471760.KS", name: "TIGER AI반도체핵심공정", desc: "AI 반도체 핵심 공정 장비 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "475310.KS", name: "SOL 반도체후공정", desc: "패키징·테스트 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "455850.KS", name: "SOL AI반도체소부장", desc: "AI 반도체 소재·부품·장비 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "487240.KS", name: "KODEX AI전력핵심설비", desc: "변압기·전선·전력기기 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "491820.KS", name: "HANARO 전력설비투자", desc: "전력 설비 투자 수혜 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0117V0.KS", name: "TIGER 코리아AI전력기기TOP3플러스", desc: "HD현대일렉·LS일렉·효성중공업 중심 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "433500.KS", name: "ACE 원자력TOP10", desc: "원전 상위 10종 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0098F0.KS", name: "KODEX 원자력SMR", desc: "원전·SMR — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0091P0.KS", name: "TIGER 코리아원자력", desc: "국내 원전 밸류체인 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "377990.KS", name: "TIGER Fn신재생에너지", desc: "태양광·풍력·수소 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "385510.KS", name: "KODEX 신재생에너지액티브", desc: "신재생 액티브 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "381570.KS", name: "HANARO Fn친환경에너지", desc: "친환경 에너지 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "KLAC", name: "KLA", desc: "KLA — 검사·계측 장비 1위. 한국 후공정 다음 날 상관 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "AMKR", name: "앰코", desc: "Amkor — 미국 최대 후공정(OSAT)·첨단 패키징(CoWoS 외주). 한국 후공정·하이닉스 다음 날 상관 상위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "MPWR", name: "MPS", desc: "Monolithic Power — AI 서버·GPU 전원 칩(엔비디아 공급). 하이닉스·삼성 다음 날 상관 0.22~0.23", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GEV", name: "GE버노바", desc: "GE Vernova — 가스터빈·전력망 설비", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "OKLO", name: "오클로", desc: "Oklo — 소형모듈원전(SMR) 개발", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "FSLR", name: "퍼스트솔라", desc: "First Solar — 미국 최대 태양광 모듈", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0080G0.KS", name: "KODEX 방산TOP10", desc: "방산 상위 10종 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "463250.KS", name: "TIGER K방산&우주", desc: "방산·우주항공 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ITA", name: "미국 방산 ETF", desc: "iShares 미국 항공우주·방산 — 한국 방산 다음 날 상관 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "RTX", name: "레이시온", desc: "RTX — 미사일·항공엔진. 미국 방산 대표", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0225V0.KS", name: "KODEX 미국CPU반도체TOP10", desc: "미국 CPU 반도체 10종 — 간밤 미국을 하루 시차로 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "009150.KS", name: "삼성전기", desc: "FC-BGA 기판·MLCC — CPU·AI 서버 기판", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "353200.KS", name: "대덕전자", desc: "FC-BGA·메모리 기판", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "195870.KS", name: "해성디에스", desc: "리드프레임·패키지 기판", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "381180.KS", name: "TIGER 미국필라델피아반도체나스닥", desc: "필라델피아 반도체 30종 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "390390.KS", name: "KODEX 미국반도체", desc: "미국 반도체 대표주 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "487230.KS", name: "KODEX 미국AI전력핵심인프라", desc: "미국 전력 설비·유틸리티 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "491010.KS", name: "TIGER 글로벌AI전력인프라액티브", desc: "글로벌 AI 전력 인프라 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0051G0.KS", name: "SOL 미국원자력SMR", desc: "미국 원전·SMR — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0132H0.KS", name: "KODEX 미국원자력SMR", desc: "미국 원전·SMR — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "419420.KS", name: "KODEX 미국클린에너지나스닥", desc: "미국 클린에너지 — 거래 적음 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "494840.KS", name: "TIGER 미국방산TOP10", desc: "미국 방산 10종 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0167Z0.KS", name: "KODEX 미국우주항공", desc: "미국 우주항공 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "464920.KS", name: "PLUS 일본반도체소부장", desc: "일본 반도체 소재·부품·장비 — 국내 상장, 일본장은 한국과 같은 시간", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "465660.KS", name: "TIGER 일본반도체FACTSET", desc: "일본 반도체 장비·소재 — 국내 상장, 일본장은 한국과 같은 시간", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "469160.KS", name: "ACE 일본반도체", desc: "일본 반도체 대표주 — 국내 상장, 일본장은 한국과 같은 시간", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CIEN", name: "시에나", desc: "Ciena — 광통신 네트워크 장비. 한국 광통신주 다음 날 상관 상위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "138080.KS", name: "오이솔루션", desc: "광 트랜시버", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "010170.KS", name: "대한광통신", desc: "광섬유·광케이블", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "327260.KS", name: "RF머트리얼즈", desc: "광통신·RF 패키지 — 루멘텀 공급", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "0219B0.KS", name: "KoAct 광통신&위성네트워크액티브", desc: "국내 광통신·위성 — RF머트리얼즈·우리로·대한광통신·오이솔루션 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0173Y0.KS", name: "KODEX 미국AI광통신네트워크", desc: "미국 광통신 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0215T0.KS", name: "HANARO 미국AI광통신TOP10", desc: "미국 광통신 10종 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "367760.KS", name: "RISE 네트워크인프라", desc: "삼성전기·LG이노텍·이수페타시스 등 — 기판·부품 비중", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0239Y0.KS", name: "PLUS 코리아HBM반도체", desc: "HBM 소부장 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0005G0.KS", name: "IBK K-AI반도체코어테크", desc: "삼성전기·이수페타시스 등 기판 비중 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0209Z0.KS", name: "ACE 코리아AI전력TOP10", desc: "국내 전력기기 10종 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0092B0.KS", name: "SOL 한국원자력SMR", desc: "국내 원전·SMR — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "457990.KS", name: "PLUS 태양광&ESS", desc: "태양광·ESS — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "490480.KS", name: "SOL K방산", desc: "국내 방산 — 섹터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "007660.KS", name: "이수페타시스", desc: "AI 서버·네트워크용 고다층 기판(MLB)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "COHR", name: "코히런트", desc: "Coherent — 광 트랜시버·레이저. 한국 광통신 최근 6개월 다음 날 상관 2위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "012450.KS", name: "한화에어로스페이스", desc: "방산 대장주 — 지상장비·항공엔진·우주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "WDC", name: "웨스턴디지털", desc: "Western Digital — HDD(샌디스크 분사 후). SK하이닉스 다음 날 상관 3위권", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0224D0.KS", name: "KIWOOM 미국CPU반도체TOP4+", desc: "미국 CPU 4종 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "419650.KS", name: "PLUS 글로벌수소&차세대연료전지", desc: "글로벌 수소·연료전지 — 국내 상장, 거래 적음", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ANT", name: "앤트로픽", desc: "Anthropic — AI 모델 Claude(2026-11 나스닥 상장)", tier: "T0", sector: "dashboard", direction: "direct" },   // AI 소프트웨어 탭(사용자 2026-11-19)
  { symbol: "PLTR", name: "팔란티어", desc: "Palantir — AI 데이터 분석·정부/기업 소프트웨어", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NFLX", name: "넷플릭스", desc: "Netflix — 스트리밍·광고", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CRWV", name: "코어위브", desc: "CoreWeave — GPU 임대 AI 클라우드(네오클라우드)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CRM", name: "세일즈포스", desc: "Salesforce — CRM·기업용 AI 에이전트(Agentforce)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NOW", name: "서비스나우", desc: "ServiceNow — 기업 업무 자동화·AI 에이전트", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "DELL", name: "델", desc: "Dell Technologies — AI 서버·PC", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "TLT", name: "TLT", desc: "iShares 미국 장기국채 20년+ — 금리 하락·안전자산 수요", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SOXX", name: "SOXX", desc: "iShares 미국 반도체 ETF — 반도체 전체 흐름", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "TQQQ", name: "TQQQ", desc: "나스닥100 3배 — 개인 투자자 위험 선호", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SOXL", name: "SOXL", desc: "반도체 3배 — 서학개미 최다 보유권", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "JEPQ", name: "JEPQ", desc: "JPMorgan 나스닥 커버드콜 — 월배당·인컴 수요", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SMH", name: "SMH", desc: "VanEck 반도체 ETF — 엔비디아·TSMC 비중 큼(SOXX 보다 대형주 집중)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "MRVL", name: "마벨", desc: "Marvell — 맞춤형 AI 칩(ASIC)·광통신·고속 네트워크 칩", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ARM", name: "ARM", desc: "ARM Holdings — CPU 설계(IP) 1위. AI 서버 CPU 다수가 ARM 기반", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CDNS", name: "케이던스", desc: "Cadence — 반도체 설계 소프트웨어(EDA) 양강", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "357780.KS", name: "솔브레인", desc: "식각액·반도체 공정 소재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005290.KS", name: "동진쎄미켐", desc: "포토레지스트·공정 소재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "064760.KS", name: "티씨케이", desc: "SiC 링 — 식각 장비 소모 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "166090.KS", name: "하나머티리얼즈", desc: "실리콘·SiC 식각 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "240810.KS", name: "원익IPS", desc: "증착(CVD·ALD) 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "036930.KS", name: "주성엔지니어링", desc: "ALD·증착 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "319660.KS", name: "피에스케이", desc: "드라이 스트립·세정 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "084370.KS", name: "유진테크", desc: "LPCVD·ALD 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "042700.KS", name: "한미반도체", desc: "HBM TC 본더", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "095340.KS", name: "ISC", desc: "반도체 테스트 소켓", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "089030.KS", name: "테크윙", desc: "테스트 핸들러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "067310.KS", name: "하나마이크론", desc: "패키징·테스트(OSAT)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "267260.KS", name: "HD현대일렉트릭", desc: "변압기·전력기기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "010120.KS", name: "LS일렉트릭", desc: "전력기기·배전반", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "298040.KS", name: "효성중공업", desc: "초고압 변압기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "034020.KS", name: "두산에너빌리티", desc: "원전 주기기·SMR", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "052690.KS", name: "한전기술", desc: "원전 설계", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "051600.KS", name: "한전KPS", desc: "원전 정비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  // 반도체 탭(사용자 2026-11-05) — 메모리·파운드리·팹리스·디자인하우스
  { symbol: "080220.KS", name: "제주반도체", desc: "저전력 메모리(모바일·IoT)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000990.KS", name: "DB하이텍", desc: "8인치 파운드리(전력·아날로그)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "108320.KS", name: "LX세미콘", desc: "디스플레이 구동칩(DDI)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "054450.KS", name: "텔레칩스", desc: "차량용 AP", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "102120.KS", name: "어보브반도체", desc: "MCU(가전·IoT)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "440110.KS", name: "파두", desc: "데이터센터 SSD 컨트롤러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "396270.KS", name: "넥스트칩", desc: "차량용 영상처리칩(ADAS)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "432720.KS", name: "퀄리타스반도체", desc: "고속 인터페이스 IP", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "399720.KS", name: "가온칩스", desc: "삼성 파운드리 디자인하우스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "200710.KS", name: "에이디테크놀로지", desc: "삼성 파운드리 디자인하우스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "445090.KS", name: "에이직랜드", desc: "TSMC 디자인하우스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "094360.KS", name: "칩스앤미디어", desc: "비디오 코덱 IP", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "394280.KS", name: "오픈엣지테크놀로지", desc: "AI 반도체 설계 IP(NPU·메모리 인터페이스)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "094170.KS", name: "동운아나텍", desc: "카메라 구동칩·디스플레이 전원칩", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "123860.KS", name: "아나패스", desc: "디스플레이 타이밍 컨트롤러(T-con)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "087600.KS", name: "픽셀플러스", desc: "이미지 센서(차량·보안)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "389020.KS", name: "자람테크놀로지", desc: "통신(광가입자망 PON) 칩", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "456010.KS", name: "아이씨티케이", desc: "보안 칩(PUF)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "490470.KS", name: "세미파이브", desc: "맞춤 칩 설계 플랫폼·삼성 파운드리 디자인하우스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "045970.KS", name: "코아시아", desc: "삼성 파운드리 디자인하우스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "117670.KS", name: "알파칩스", desc: "디자인하우스(옛 알파홀딩스)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005935.KS", name: "삼성전자우", desc: "삼성전자 우선주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "402340.KS", name: "SK스퀘어", desc: "SK하이닉스 최대주주(지주) — 하이닉스 주가를 따라간다", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  // 업종 탭 전체 점검 추가(사용자 2026-11-05 "다 넣어")
  { symbol: "323280.KS", name: "태성", desc: "PCB·유리기판 습식 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "161580.KS", name: "필옵틱스", desc: "유리기판 TGV 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "420770.KS", name: "기가비스", desc: "기판 검사·수리 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "083450.KS", name: "GST", desc: "스크러버·칠러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "089970.KS", name: "브이엠", desc: "식각 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "029460.KS", name: "케이씨", desc: "가스 공급 장치", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "036200.KS", name: "유니셈", desc: "스크러버·칠러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "417840.KS", name: "저스템", desc: "EFEM 질소 퍼지", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "031980.KS", name: "피에스케이홀딩스", desc: "디스컴·리플로우(HBM)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "064290.KS", name: "인텍플러스", desc: "외관 검사 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "425420.KS", name: "티에프이", desc: "테스트 소켓·보드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "092870.KS", name: "엑시콘", desc: "메모리 테스터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "098120.KS", name: "마이크로컨텍솔", desc: "번인 소켓", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "036540.KS", name: "SFA반도체", desc: "패키징·테스트(OSAT)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "033160.KS", name: "엠케이전자", desc: "본딩와이어·솔더볼", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "112290.KS", name: "와이씨켐", desc: "포토레지스트 린스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "317330.KS", name: "덕산테코피아", desc: "전구체", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "425040.KS", name: "티이엠씨", desc: "반도체 특수가스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "445180.KS", name: "퓨릿", desc: "반도체 용제 재생", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "272110.KS", name: "케이엔제이", desc: "SiC 포커스링", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "036810.KS", name: "에프에스티", desc: "펠리클·칠러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "252990.KS", name: "샘씨엔에스", desc: "프로브카드 세라믹 기판", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "083310.KS", name: "엘오티베큠", desc: "진공 펌프", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "452430.KS", name: "사피엔반도체", desc: "마이크로LED 구동칩", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "368770.KS", name: "파이버프로", desc: "광섬유 부품·센서", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000500.KS", name: "가온전선", desc: "광케이블", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "115440.KS", name: "우리넷", desc: "광전송 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "264450.KS", name: "유비쿼스", desc: "스위치·라우터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "082920.KS", name: "비츠로셀", desc: "리튬 1차전지(군용·스마트미터)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005420.KS", name: "코스모화학", desc: "전구체 원료(황산코발트)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "365340.KS", name: "성일하이텍", desc: "폐배터리 재활용", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "101360.KS", name: "에코앤드림", desc: "전구체", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "025900.KS", name: "동화기업", desc: "전해액", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "121600.KS", name: "나노신소재", desc: "CNT 도전재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "457190.KS", name: "이수스페셜티케미컬", desc: "고체전해질 황화리튬", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "008730.KS", name: "율촌화학", desc: "파우치 필름", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "372170.KS", name: "윤성에프앤씨", desc: "전극 믹싱 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "302430.KS", name: "이노메트리", desc: "셀 X-ray 검사", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "290670.KS", name: "대보마그네틱", desc: "전자석 탈철기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "014820.KS", name: "동원시스템즈", desc: "원통형 배터리 캔", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "002710.KS", name: "TCC스틸", desc: "니켈도금강판(캔 소재)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "262260.KS", name: "에이프로", desc: "셀 활성화 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "095910.KS", name: "에스에너지", desc: "태양광 모듈·발전소", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "044490.KS", name: "태웅", desc: "풍력 타워 플랜지·단조", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "271940.KS", name: "일진하이솔루스", desc: "수소 저장 탱크", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "298050.KS", name: "HS효성첨단소재", desc: "탄소섬유(수소탱크)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "105740.KS", name: "디케이락", desc: "수소 밸브·피팅", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "120110.KS", name: "코오롱인더", desc: "연료전지 막", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "042370.KS", name: "비츠로테크", desc: "핵융합·원전 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "439260.KS", name: "대한조선", desc: "중형 탱커 조선", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "097230.KS", name: "HJ중공업", desc: "함정·상선 건조", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "0008Z0.KS", name: "에스엔시스", desc: "선박 배전반·평형수 처리", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "460930.KS", name: "현대힘스", desc: "선박 블록·기자재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "108380.KS", name: "대양전기공업", desc: "선박 조명·배전", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "064820.KS", name: "케이프", desc: "엔진 실린더라이너", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "092460.KS", name: "한라IMS", desc: "밸브 원격제어·레벨 계측", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "101930.KS", name: "인화정공", desc: "선박 엔진 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "086670.KS", name: "비엠티", desc: "배관 피팅·밸브", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "085310.KS", name: "엔케이", desc: "LNG선 고압가스 용기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "064960.KS", name: "SNT모티브", desc: "개인화기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "274090.KS", name: "켄코아에어로스페이스", desc: "항공기 구조물", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "361390.KS", name: "제노코", desc: "방산 위성·통신 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "448710.KS", name: "코츠테크놀로지", desc: "방산 전자장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "484870.KS", name: "엠앤씨솔루션", desc: "K9 유압 구동장치", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "484590.KS", name: "삼양컴텍", desc: "방탄 장갑재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006280.KS", name: "녹십자", desc: "혈액제제·백신", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "069620.KS", name: "대웅제약", desc: "보툴리눔(나보타)·대형 제약", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "185750.KS", name: "종근당", desc: "대형 제약", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "008930.KS", name: "한미사이언스", desc: "한미약품 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "053030.KS", name: "바이넥스", desc: "CDMO", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000250.KS", name: "삼천당제약", desc: "먹는 비만약 플랫폼", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "347850.KS", name: "디앤디파마텍", desc: "GLP-1 신약 기술수출", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "039200.KS", name: "오스코텍", desc: "렉라자 원개발", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "226950.KS", name: "올릭스", desc: "RNAi 신약", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "475830.KS", name: "오름테라퓨틱", desc: "표적 항암(TPD²)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "086900.KS", name: "메디톡스", desc: "보툴리눔", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "328130.KS", name: "루닛", desc: "AI 의료영상", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "043150.KS", name: "바텍", desc: "치과 영상장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "041830.KS", name: "인바디", desc: "체성분 분석기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "099190.KS", name: "아이센스", desc: "혈당 측정기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "455900.KS", name: "엔젤로보틱스", desc: "웨어러블 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "056080.KS", name: "유진로봇", desc: "청소·물류 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "060280.KS", name: "큐렉소", desc: "수술 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "098460.KS", name: "고영", desc: "뇌수술 로봇·3D 검사", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "389500.KS", name: "에스비비테크", desc: "로봇 감속기·베어링", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "004380.KS", name: "삼익THK", desc: "LM 가이드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "140670.KS", name: "알에스오토메이션", desc: "모터 드라이브", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "059120.KS", name: "아진엑스텍", desc: "모션 제어칩", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "319400.KS", name: "현대무벡스", desc: "물류 자동화", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "007820.KS", name: "엠엑스로보틱스", desc: "물류 자동화(옛 에스엠코어)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "138040.KS", name: "메리츠금융지주", desc: "금융지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "175330.KS", name: "JB금융지주", desc: "지방 금융지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "139130.KS", name: "iM금융지주", desc: "옛 DGB", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "001720.KS", name: "신영증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "030610.KS", name: "교보증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "001500.KS", name: "현대차증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003530.KS", name: "한화투자증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003470.KS", name: "유안타증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "085620.KS", name: "미래에셋생명", desc: "생명보험", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000540.KS", name: "흥국화재", desc: "손해보험", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "018250.KS", name: "애경산업", desc: "화장품 브랜드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "439090.KS", name: "마녀공장", desc: "화장품 브랜드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "114840.KS", name: "아이패밀리에스씨", desc: "색조 '롬앤'", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "092730.KS", name: "네오팜", desc: "더마 화장품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "123690.KS", name: "한국화장품", desc: "화장품 브랜드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "950140.KS", name: "잉글우드랩", desc: "ODM(미국 공장)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "024720.KS", name: "콜마홀딩스", desc: "한국콜마 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "044820.KS", name: "코스맥스비티아이", desc: "코스맥스 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "009830.KS", name: "한화솔루션", desc: "태양광(큐셀)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "112610.KS", name: "씨에스윈드", desc: "풍력 타워", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "336260.KS", name: "두산퓨얼셀", desc: "연료전지", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "UCTT",     name: "울트라클린",   desc: "Ultra Clean — 반도체 장비 부품·가스 서브시스템. 한국 부품(원익QnC·하나머티리얼즈·티씨케이) 다음 날 상관 +0.31", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ENTG",     name: "엔테그리스",   desc: "Entegris — 웨이퍼 소모품·특수화학 소재. 한국 소재(솔브레인·동진쎄미켐·한솔케미칼) 다음 날 상관 +0.26", tier: "T0", sector: "dashboard", direction: "direct" },
  // AI 반도체·인프라 대표주 (NVDA 는 위 메모리/AI 줄)
  { symbol: "AMD",      name: "AMD",         desc: "AMD — CPU·GPU. NVDA 의 AI 가속기 경쟁자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "AVGO",     name: "브로드컴",     desc: "Broadcom — AI 네트워킹·커스텀 실리콘(ASIC). NVDA 다음 AI 핵심", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ORCL",     name: "오라클",       desc: "Oracle — 클라우드(OCI)·AI 캐펙스 수혜", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "INTC",     name: "인텔",         desc: "Intel — CPU·파운드리. 미국 반도체 심리 게이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "MX", name: "매그나칩", desc: "Magnachip — 한국 기반 팹리스(디스플레이 구동칩·전력반도체)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "TSEM", name: "타워세미컨덕터", desc: "Tower Semiconductor — 특수 공정 파운드리", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "AAOI", name: "AAOI", desc: "Applied Optoelectronics — 데이터센터 광트랜시버", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "FN", name: "패브리넷", desc: "Fabrinet — 광부품 위탁 생산", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GLW", name: "코닝", desc: "Corning — 광섬유·광케이블", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ENPH", name: "엔페이즈", desc: "Enphase — 태양광 마이크로인버터", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "PLUG", name: "플러그파워", desc: "Plug Power — 수소 연료전지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "VST", name: "비스트라", desc: "Vistra — 원전 보유 발전사", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LEU", name: "센트러스", desc: "Centrus — 농축 우라늄(HALEU)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LHX", name: "L3해리스", desc: "L3Harris — 방산 전자·통신·위성", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GFS",      name: "글로벌파운드리스", desc: "GlobalFoundries — 미국 파운드리(성숙 공정·차량·통신). DB하이텍과 같은 결", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "UMC",      name: "UMC(ADR)",     desc: "UMC — 대만 2위 파운드리(성숙 공정)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SNPS",     name: "시놉시스",     desc: "Synopsys — 반도체 설계 도구(EDA)·설계 IP 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "QCOM",     name: "퀄컴",         desc: "Qualcomm — 모바일 AP(스냅드래곤)·모뎀 팹리스. 스마트폰 수요·온디바이스 AI 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "TSM",      name: "TSMC(ADR)",   desc: "TSMC ADR(뉴욕 상장) — 세계 최대 파운드리(NVDA·AMD·애플 칩 위탁생산). 반도체 전방수요·삼성 파운드리 경쟁 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  // 일본 반도체 — 한국과 같은 시간에 열리는 도쿄 본주(야후). 한국 반도체와 당일 상관 0.5~0.69.
  { symbol: "^HSI",     name: "홍콩항셍",       desc: "홍콩 항셍지수 — 텐센트·알리바바·HSBC 등. 중국 경기·빅테크 체온계 (야후)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "000001.SS", name: "상해종합",    desc: "상하이 종합지수 — 중국 본토 A주 전체. 한국 수출(중국) 경기 가늠자 (야후)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^TWII",    name: "대만 가권",     desc: "대만 가권지수 — TSMC 비중 큼. 한국과 같은 수출·반도체 시장이라 코스피와 같이 가는 편 (야후)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "^N225",    name: "닛케이",       desc: "닛케이225 — 도쿄일렉트론·어드반테스트 등 반도체 비중 큼", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "8035.T",   name: "도쿄일렉트론", desc: "Tokyo Electron — 세계 3위 전공정 장비(증착·식각·코터). 한국 전공정 장비 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "6857.T",   name: "어드반테스트", desc: "Advantest — 반도체 테스터 1위(HBM·AI칩 테스트). 한국 후공정·테스트 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "285A.T",   name: "키옥시아",     desc: "Kioxia 도쿄 본주(엔) — NAND 메모리. 삼성·하이닉스 메모리와 같은 사이클", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "6146.T",   name: "디스코",       desc: "DISCO — 웨이퍼 절단·연마 장비 1위(HBM 적층 필수). 한국 장비주(HPSP·전공정)와 가장 붙어 다님", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "4186.T",   name: "도쿄오카",     desc: "Tokyo Ohka(TOK) — 포토레지스트 소재. 일본 소재주 중 하이닉스와 동행 최고", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "4062.T",   name: "이비덴",       desc: "Ibiden — AI·서버 CPU 패키지 기판(엔비디아·인텔). 한국 기판주 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "KXIAY",    name: "키오시아(ADR)", desc: "Kioxia ADR(미국 OTC) — NAND 플래시 대표(구 도시바 메모리). 삼성·하이닉스 NAND 경쟁 가늠자. 토스 미지원 → 달러 표시", tier: "T0", sector: "dashboard", direction: "direct" },
  // 행 3.5 — 미국 빅테크 개별주 (Mag7 + 스페이스X, NVDA 는 반도체 줄에 있음). 가격·링크 모두 토스.
  { symbol: "AAPL",     name: "애플",         desc: "Apple — 아이폰·서비스. 미국 시총 1위급 소비 가늠자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "MSFT",     name: "마이크로소프트", desc: "Microsoft — 클라우드(Azure)·AI(코파일럿). 엔터프라이즈 대표", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GOOGL",    name: "알파벳",       desc: "Alphabet(구글) — 검색·유튜브·클라우드·제미나이", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "AMZN",     name: "아마존",       desc: "Amazon — 이커머스·AWS 클라우드", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "META",     name: "메타",         desc: "Meta — 광고·SNS·AI 인프라 투자", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "TSLA",     name: "테슬라",       desc: "Tesla — 전기차·로보택시·에너지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SPCX",     name: "스페이스X",    desc: "SpaceX (SPCX) — 우주 발사·스타링크. NASDAQ 상장 주식", tier: "T0", sector: "dashboard", direction: "direct" },
  // 행 4 — 미국 대표 ETF
  { symbol: "SPY",      name: "SPY",         desc: "SPDR S&P 500 — 미국 대형주 추종", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "QQQ",      name: "QQQ",         desc: "Invesco NASDAQ 100 — 미국 대형 기술주", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "DIA",      name: "DIA",         desc: "SPDR Dow Jones 30 — 미국 대형주 30선", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "IWM",      name: "IWM",         desc: "iShares Russell 2000 — 미국 소형주", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "VTI",      name: "VTI",         desc: "Vanguard Total Stock Market — 미국 전체", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SCHD",     name: "SCHD",        desc: "Schwab US Dividend Equity — 미국 우량 고배당 100선. 국내 '미국배당다우존스' ETF 들의 원본 지수", tier: "T0", sector: "dashboard", direction: "direct" },
  // 행 6 — 한국 섹터 KODEX ETF (대표 1개씩, .KS suffix → Yahoo 통해 일관 fetch)
  { symbol: "091160.KS", name: "KODEX 반도체",     desc: "한국 반도체 ETF — 삼성·하이닉스 대표", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "117700.KS", name: "KODEX 건설",       desc: "한국 건설주 ETF — 현대건설/삼성물산/GS건설", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "305720.KS", name: "KODEX 2차전지",    desc: "2차전지 산업 ETF — LG·SK", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LIT", name: "리튬·배터리 ETF", desc: "Global X 리튬·2차전지 ETF — 한국 2차전지 다음 날 상관 0.24(1년)·0.45(3개월), 미국 쪽 유일", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "394670.KS", name: "TIGER 글로벌리튬&2차전지", desc: "글로벌 리튬·배터리 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "371460.KS", name: "TIGER 차이나전기차", desc: "중국 전기차·배터리 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  // 지수(대장주) 페이지 — 섹터 ETF ➜ 대장주(최근 3개월 거래대금 순, 2026-10-06)
  { symbol: "011070.KS", name: "LG이노텍", desc: "카메라모듈·기판", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "007810.KS", name: "코리아써키트", desc: "PCB·패키지 기판(영풍 계열)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "090460.KS", name: "비에이치", desc: "연성회로기판(FPCB)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "051370.KS", name: "인터플렉스", desc: "연성회로기판(FPCB)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "066900.KS", name: "디에이피", desc: "HDI·PCB 기판", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "281820.KS", name: "케이씨텍", desc: "CMP 장비·슬러리", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "039030.KS", name: "이오테크닉스", desc: "레이저 마킹·어닐링 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "348210.KS", name: "넥스틴", desc: "웨이퍼 패턴 검사 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "140860.KS", name: "파크시스템스", desc: "원자현미경(AFM) 계측 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "322310.KS", name: "오로스테크놀로지", desc: "오버레이 계측 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "039440.KS", name: "에스티아이", desc: "CCSS·리플로우 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "079370.KS", name: "제우스", desc: "세정 장비·반송 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "232140.KS", name: "와이씨", desc: "메모리 테스터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003160.KS", name: "디아이", desc: "번인 테스터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "131970.KS", name: "두산테스나", desc: "비메모리 테스트(OSAT)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "033640.KS", name: "네패스", desc: "WLP·패키징(OSAT)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "061970.KS", name: "LB세미콘", desc: "DDI 범핑·테스트(OSAT)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "131290.KS", name: "티에스이", desc: "프로브카드·테스트 소켓", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "053610.KS", name: "프로텍", desc: "디스펜서·레이저 본더", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "217190.KS", name: "제너셈", desc: "테스트 핸들러·쏘잉 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "014680.KS", name: "한솔케미칼", desc: "과산화수소·프리커서", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "093370.KS", name: "후성", desc: "특수가스(WF6 등)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "077360.KS", name: "덕산하이메탈", desc: "솔더볼·메탈 소재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "104830.KS", name: "원익머트리얼즈", desc: "특수가스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "281740.KS", name: "레이크머티리얼즈", desc: "프리커서(High-k)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "092070.KS", name: "디엔에프", desc: "프리커서", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "101490.KS", name: "에스앤에스텍", desc: "블랭크마스크", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "059090.KS", name: "미코", desc: "세라믹 히터·부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "183300.KS", name: "코미코", desc: "장비 부품 세정·코팅", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "101160.KS", name: "월덱스", desc: "실리콘 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "146320.KS", name: "비씨엔씨", desc: "쿼츠·SiC 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "416180.KS", name: "신성에스티", desc: "ESS 배터리 부품·모듈 케이스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005070.KS", name: "코스모신소재", desc: "양극재·이형필름", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "450080.KS", name: "에코프로머티", desc: "전구체", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "361610.KS", name: "SK아이이테크놀로지", desc: "분리막", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "336370.KS", name: "솔루스첨단소재", desc: "전지박(동박)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "020150.KS", name: "롯데에너지머티리얼즈", desc: "전지박(동박)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "278280.KS", name: "천보", desc: "전해질 첨가제", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "078600.KS", name: "대주전자재료", desc: "실리콘 음극재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "393890.KS", name: "더블유씨피", desc: "분리막", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006110.KS", name: "삼아알미늄", desc: "양극 알루미늄박", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "137400.KS", name: "피엔티", desc: "전극 공정 장비(롤투롤)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "299030.KS", name: "하나기술", desc: "조립·화성 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "222080.KS", name: "SFA넥셀", desc: "2차전지 장비(옛 씨아이에스)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "259630.KS", name: "엠플러스", desc: "조립 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "217820.KS", name: "원익피앤이", desc: "화성·충방전 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "091580.KS", name: "상신이디피", desc: "원통형 캔", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "243840.KS", name: "신흥에스이씨", desc: "캡어셈블리·안전 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "071970.KS", name: "HD현대마린엔진", desc: "선박 엔진", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "075580.KS", name: "세진중공업", desc: "선박 데크하우스·블록", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "033500.KS", name: "동성화인텍", desc: "LNG선 보냉재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "017960.KS", name: "한국카본", desc: "LNG선 보냉재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "014620.KS", name: "성광벤드", desc: "조선·플랜트 배관 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "023160.KS", name: "태광", desc: "배관 피팅", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "013030.KS", name: "하이록코리아", desc: "배관 밸브·피팅", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "077970.KS", name: "STX엔진", desc: "선박·방산 엔진", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "010820.KS", name: "퍼스텍", desc: "유도무기 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "065450.KS", name: "빅텍", desc: "전자전·전원 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "013810.KS", name: "스페코", desc: "방산 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003570.KS", name: "SNT다이내믹스", desc: "전차 변속기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005870.KS", name: "휴니드", desc: "군 통신", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "214430.KS", name: "아이쓰리시스템", desc: "적외선 영상센서", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "105840.KS", name: "우진", desc: "원전 계측기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "094820.KS", name: "일진파워", desc: "원전 정비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "019990.KS", name: "에너토크", desc: "원전 밸브 구동기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "189860.KS", name: "서전기전", desc: "원전 배전반", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "126720.KS", name: "수산인더스트리", desc: "원전 정비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "046970.KS", name: "우리로", desc: "광 수동부품(광분배기)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "069540.KS", name: "빛과전자", desc: "광 트랜시버", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "388790.KS", name: "라이콤", desc: "광 증폭기·모듈", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "380540.KS", name: "옵티코어", desc: "광 트랜시버", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "056360.KS", name: "코위버", desc: "광 전송장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "039560.KS", name: "다산네트웍스", desc: "유선 네트워크 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "230240.KS", name: "에치에프알", desc: "유무선 전송장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "050890.KS", name: "쏠리드", desc: "광중계기·네트워크", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "100590.KS", name: "머큐리", desc: "통신 장비(AP·광단말)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 광통신 탭(사용자 2026-11-05)
  { symbol: "404120.KS", name: "TIME K신재생에너지액티브", desc: "국내 신재생에너지 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "011930.KS", name: "신성이엔지", desc: "태양광 장비·클린룸", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭(사용자 2026-11-05)
  { symbol: "100090.KS", name: "SK오션플랜트", desc: "해상풍력 하부구조", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭(사용자 2026-11-05)
  { symbol: "297090.KS", name: "씨에스베어링", desc: "풍력 베어링", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭(사용자 2026-11-05)
  { symbol: "382900.KS", name: "범한퓨얼셀", desc: "수소 연료전지", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭(사용자 2026-11-05)
  { symbol: "089980.KS", name: "상아프론테크", desc: "수소 연료전지 소재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭(사용자 2026-11-05)
  { symbol: "086390.KS", name: "유니테스트", desc: "우주태양광·페로브스카이트 테마", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭 우주태양광 칸(사용자 2026-11-30)
  { symbol: "171090.KS", name: "선익시스템", desc: "우주태양광·페로브스카이트 테마", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭 우주태양광 칸(사용자 2026-11-30)
  { symbol: "357550.KS", name: "석경에이티", desc: "우주태양광·페로브스카이트 테마", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭 우주태양광 칸(사용자 2026-11-30)
  { symbol: "489500.KS", name: "엘케이켐", desc: "우주태양광·페로브스카이트 테마", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭 우주태양광 칸(사용자 2026-11-30)
  { symbol: "241770.KS", name: "메카로", desc: "우주태양광·페로브스카이트 테마", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭 우주태양광 칸(사용자 2026-11-30)
  { symbol: "255440.KS", name: "야스", desc: "우주태양광·페로브스카이트 테마", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 친환경 탭 우주태양광 칸(사용자 2026-11-30)
  { symbol: "130660.KS", name: "한전산업", desc: "원전 운전·정비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 원전 탭(사용자 2026-11-05 "다 넣자")
  { symbol: "457550.KS", name: "우진엔텍", desc: "원전 계측·정비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 원전 탭(사용자 2026-11-05 "다 넣자")
  { symbol: "046120.KS", name: "오르비텍", desc: "방사선 관리·원전 해체", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 원전 탭(사용자 2026-11-05 "다 넣자")
  { symbol: "036190.KS", name: "금화피에스시", desc: "발전소 정비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 원전 탭(사용자 2026-11-05 "다 넣자")
  { symbol: "011700.KS", name: "한신기계", desc: "원전 공기압축기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 원전 탭(사용자 2026-11-05 "다 넣자")
  { symbol: "028260.KS", name: "삼성물산", desc: "원전 시공·SMR 투자", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 원전 탭(사용자 2026-11-05 "다 넣자")
  { symbol: "018290.KS", name: "브이티", desc: "화장품 브랜드(리들샷)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "241710.KS", name: "코스메카코리아", desc: "화장품 ODM", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "352480.KS", name: "씨앤씨인터내셔널", desc: "색조 ODM", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "237880.KS", name: "클리오", desc: "색조 브랜드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "214420.KS", name: "토니모리", desc: "화장품 브랜드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "251970.KS", name: "펌텍코리아", desc: "화장품 용기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "002790.KS", name: "아모레퍼시픽홀딩스", desc: "아모레 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "HII", name: "헌팅턴잉걸스", desc: "Huntington Ingalls — 미 해군 조선(항모·잠수함). 한미 조선 협력의 미국 쪽 대장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ELF", name: "e.l.f.", desc: "e.l.f. Beauty — 미국 저가 색조. K-뷰티와 같은 '가성비' 수요", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "EL", name: "에스티로더", desc: "Estée Lauder — 글로벌 프리미엄 화장품, 중국 면세 의존", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "4911.T", name: "시세이도", desc: "Shiseido — 일본 화장품 1위, 중국·면세 비중 큼", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0239Z0.KS", name: "PLUS AI반도체소부장액티브", desc: "반도체 소부장 액티브 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0254H0.KS", name: "RISE 반도체소부장액티브", desc: "반도체 소부장 액티브 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "364980.KS", name: "TIGER 2차전지TOP10", desc: "2차전지 상위 10종 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "461950.KS", name: "KODEX 2차전지핵심소재10", desc: "2차전지 소재 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "494670.KS", name: "TIGER 조선TOP10", desc: "조선 상위 10종 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0115D0.KS", name: "KODEX 조선TOP10", desc: "조선 상위 10종 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0141S0.KS", name: "SOL 조선기자재", desc: "조선 기자재 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "434730.KS", name: "HANARO 원자력iSelect", desc: "원전 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "479850.KS", name: "HANARO K-뷰티", desc: "K-뷰티 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0008T0.KS", name: "SOL 화장품TOP3플러스", desc: "화장품 상위 3종 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "128940.KS", name: "한미약품", desc: "신약·기술수출", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "326030.KS", name: "SK바이오팜", desc: "뇌전증 신약(세노바메이트)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "298380.KS", name: "에이비엘바이오", desc: "이중항체 플랫폼·기술수출", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "302440.KS", name: "SK바이오사이언스", desc: "백신·CDMO", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "950160.KS", name: "코오롱티슈진", desc: "골관절염 유전자치료제", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "237690.KS", name: "에스티팜", desc: "올리고 CDMO", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "087010.KS", name: "펩트론", desc: "약효 지속 플랫폼", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "145720.KS", name: "덴티움", desc: "임플란트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "310210.KS", name: "보로노이", desc: "표적 항암 신약", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "160190.KS", name: "하이젠알앤엠", desc: "로봇 구동기(서보모터)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "270660.KS", name: "에브리봇", desc: "가정용 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "117730.KS", name: "티로보틱스", desc: "진공 이송 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "090710.KS", name: "휴림로봇", desc: "산업용 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "437730.KS", name: "삼현", desc: "로봇 구동 모듈", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "348340.KS", name: "뉴로메카", desc: "협동 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "143860.KS", name: "TIGER 헬스케어", desc: "헬스케어 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "364970.KS", name: "TIGER 바이오TOP10", desc: "바이오 상위 10종 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0168K0.KS", name: "TIGER 기술이전바이오액티브", desc: "기술수출 바이오 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "091220.KS", name: "TIGER 은행", desc: "은행 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "157500.KS", name: "TIGER 증권", desc: "증권 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0177X0.KS", name: "ACE K휴머노이드로봇산업TOP2+", desc: "휴머노이드 로봇 ETF — 업종 페이지", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NVO", name: "노보노디스크", desc: "Novo Nordisk — 비만약(위고비) 1위 경쟁, 글로벌 제약 체온계", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "6954.T", name: "화낙", desc: "Fanuc — 세계 산업용 로봇·CNC 1위(일본, 장중)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "6506.T", name: "야스카와전기", desc: "Yaskawa — 산업용 로봇·서보모터(일본, 장중)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "356860.KS", name: "티엘비", desc: "메모리 모듈 기판(DDR5·SSD)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "058470.KS", name: "리노공업", desc: "테스트 소켓·핀(리노핀)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "102710.KS", name: "이엔에프테크놀로지", desc: "식각액·신너 등 공정 소재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "074600.KS", name: "원익QnC", desc: "쿼츠 웨어 — 장비 소모 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "222800.KS", name: "심텍", desc: "메모리 기판", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "403870.KS", name: "HPSP", desc: "고압 수소 어닐링", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "095610.KS", name: "테스", desc: "증착·식각 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "001440.KS", name: "대한전선", desc: "전선", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "062040.KS", name: "산일전기", desc: "특수 변압기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006260.KS", name: "LS", desc: "전선·전력 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "103590.KS", name: "일진전기", desc: "변압기·전선", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "015760.KS", name: "한국전력", desc: "전력 공기업", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "032820.KS", name: "우리기술", desc: "원전 제어계측", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "083650.KS", name: "비에이치아이", desc: "원전 보조기기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006910.KS", name: "보성파워텍", desc: "송전 철탑", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "119850.KS", name: "지엔씨에너지", desc: "데이터센터 비상발전·ESS", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "178320.KS", name: "서진시스템", desc: "ESS 함체·시스템", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "126340.KS", name: "비나텍", desc: "슈퍼커패시터(전력 보조 저장)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "417200.KS", name: "LS머트리얼즈", desc: "울트라커패시터·ESS 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "107640.KS", name: "한중엔시에스", desc: "ESS 냉각 장치", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "475150.KS", name: "SK이터닉스", desc: "신재생 발전 개발", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "010060.KS", name: "OCI홀딩스", desc: "폴리실리콘", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "322000.KS", name: "HD현대에너지솔루션", desc: "태양광 모듈", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "389260.KS", name: "대명에너지", desc: "풍력·태양광 발전", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "018000.KS", name: "유니슨", desc: "풍력 발전기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "079550.KS", name: "LIG넥스원", desc: "미사일", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "064350.KS", name: "현대로템", desc: "K2 전차·철도", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "047810.KS", name: "한국항공우주", desc: "항공기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "272210.KS", name: "한화시스템", desc: "방산 전자", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "099320.KS", name: "쎄트렉아이", desc: "위성", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "058610.KS", name: "에스피지", desc: "감속기·모터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "454910.KS", name: "두산로보틱스", desc: "협동로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "090360.KS", name: "로보스타", desc: "산업용 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "466100.KS", name: "클로봇", desc: "서비스 로봇 SW", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "388720.KS", name: "유일로보틱스", desc: "산업용 로봇", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "066970.KS", name: "엘앤에프", desc: "양극재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "247540.KS", name: "에코프로비엠", desc: "양극재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "348370.KS", name: "엔켐", desc: "전해액", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "307950.KS", name: "현대오토에버", desc: "차량 SW·IT", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "018880.KS", name: "한온시스템", desc: "열관리 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "011210.KS", name: "현대위아", desc: "부품·공작기계", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "082740.KS", name: "한화엔진", desc: "선박 엔진", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "443060.KS", name: "HD현대마린솔루션", desc: "선박 AS·친환경 개조", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "028050.KS", name: "삼성E&A", desc: "플랜트 EPC", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "294870.KS", name: "HDC현대산업개발", desc: "건설 — 주택", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "103140.KS", name: "풍산", desc: "구리 가공·탄약", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "001430.KS", name: "세아베스틸지주", desc: "특수강", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000670.KS", name: "영풍", desc: "비철 제련", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "460860.KS", name: "동국제강", desc: "철강", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "011790.KS", name: "SKC", desc: "화학·동박", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "011780.KS", name: "금호석유화학", desc: "합성고무", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "298020.KS", name: "효성티앤씨", desc: "스판덱스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "024110.KS", name: "기업은행", desc: "국책 은행", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "323410.KS", name: "카카오뱅크", desc: "인터넷 은행", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "138930.KS", name: "BNK금융지주", desc: "지방 금융지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "016360.KS", name: "삼성증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003540.KS", name: "대신증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "001450.KS", name: "현대해상", desc: "손해보험", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000370.KS", name: "한화손해보험", desc: "손해보험", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003690.KS", name: "코리안리", desc: "재보험", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "028300.KS", name: "HLB", desc: "항암 신약(리보세라닙)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "141080.KS", name: "리가켐바이오", desc: "ADC 기술이전", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "216080.KS", name: "제테마", desc: "필러·톡신", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "200670.KS", name: "휴메딕스", desc: "필러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "099430.KS", name: "바이오플러스", desc: "필러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "257720.KS", name: "실리콘투", desc: "K뷰티 유통", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "483650.KS", name: "달바글로벌", desc: "화장품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "051900.KS", name: "LG생활건강", desc: "화장품·생활용품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "004370.KS", name: "농심", desc: "라면", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005180.KS", name: "빙그레", desc: "유제품·빙과", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "007310.KS", name: "오뚜기", desc: "식품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "022100.KS", name: "포스코DX", desc: "IT 서비스·자동화", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "377300.KS", name: "카카오페이", desc: "핀테크", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "030520.KS", name: "한글과컴퓨터", desc: "SW", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "263750.KS", name: "펄어비스", desc: "게임 — 붉은사막", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "112040.KS", name: "위메이드", desc: "게임·블록체인", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "293490.KS", name: "카카오게임즈", desc: "게임", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "035760.KS", name: "CJ ENM", desc: "미디어·콘텐츠", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "376300.KS", name: "디어유", desc: "팬 플랫폼(버블)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "253450.KS", name: "스튜디오드래곤", desc: "드라마 제작", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "462900.KS", name: "KoAct 바이오헬스케어", desc: "바이오·헬스케어 액티브 ETF — 바이오 ETF 중 거래대금 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "157490.KS", name: "TIGER 소프트웨어", desc: "국내 소프트웨어·인터넷 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "373220.KS", name: "LG에너지솔루션", desc: "2차전지 셀 1위", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006400.KS", name: "삼성SDI", desc: "2차전지 셀", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "086520.KS", name: "에코프로", desc: "양극재 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003670.KS", name: "포스코퓨처엠", desc: "양극재·음극재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005380.KS", name: "현대차", desc: "완성차 1위", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "012330.KS", name: "현대모비스", desc: "자동차 부품·모듈", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000270.KS", name: "기아", desc: "완성차", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "204320.KS", name: "HL만도", desc: "제동·조향 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "329180.KS", name: "HD현대중공업", desc: "조선 — 상선·방산함", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "042660.KS", name: "한화오션", desc: "조선 — LNG선·잠수함", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "010140.KS", name: "삼성중공업", desc: "조선 — LNG선·해양플랜트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "009540.KS", name: "HD한국조선해양", desc: "조선 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "047040.KS", name: "대우건설", desc: "건설 — 주택·해외(원전)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006360.KS", name: "GS건설", desc: "건설 — 주택", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000720.KS", name: "현대건설", desc: "건설 대장 — 원전·해외", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "375500.KS", name: "DL이앤씨", desc: "건설 — 주택·플랜트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005490.KS", name: "POSCO홀딩스", desc: "철강·2차전지 소재 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "010130.KS", name: "고려아연", desc: "비철금속 제련", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "004020.KS", name: "현대제철", desc: "철강", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "096770.KS", name: "SK이노베이션", desc: "정유·배터리", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "010950.KS", name: "S-Oil", desc: "정유", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "051910.KS", name: "LG화학", desc: "석유화학·배터리 소재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "011170.KS", name: "롯데케미칼", desc: "석유화학", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "105560.KS", name: "KB금융", desc: "금융지주 1위", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "055550.KS", name: "신한지주", desc: "금융지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "086790.KS", name: "하나금융지주", desc: "금융지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "316140.KS", name: "우리금융지주", desc: "금융지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006800.KS", name: "미래에셋증권", desc: "증권 1위", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "071050.KS", name: "한국금융지주", desc: "한국투자증권 지주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "039490.KS", name: "키움증권", desc: "리테일 증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005940.KS", name: "NH투자증권", desc: "증권", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "032830.KS", name: "삼성생명", desc: "생명보험 1위", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000810.KS", name: "삼성화재", desc: "손해보험 1위", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005830.KS", name: "DB손해보험", desc: "손해보험", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "088350.KS", name: "한화생명", desc: "생명보험", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "196170.KS", name: "알테오젠", desc: "피하주사 플랫폼(ALT-B4) 기술이전", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "068270.KS", name: "셀트리온", desc: "바이오시밀러", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "207940.KS", name: "삼성바이오로직스", desc: "바이오 CDMO 1위", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "000100.KS", name: "유한양행", desc: "제약 — 렉라자", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "307510.KS", name: "TIGER 의료기기", desc: "의료기기 ETF — 파마리서치·씨젠·클래시스 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "214450.KS", name: "파마리서치", desc: "리쥬란 — 스킨부스터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "145020.KS", name: "휴젤", desc: "보툴리눔 톡신", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "214150.KS", name: "클래시스", desc: "미용 의료기기(슈링크)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "336570.KS", name: "원텍", desc: "미용 레이저 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "278470.KS", name: "에이피알", desc: "뷰티 디바이스·화장품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "161890.KS", name: "한국콜마", desc: "화장품 ODM", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "090430.KS", name: "아모레퍼시픽", desc: "화장품 대장", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "192820.KS", name: "코스맥스", desc: "화장품 ODM", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "003230.KS", name: "삼양식품", desc: "불닭 — K푸드 수출", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "033780.KS", name: "KT&G", desc: "담배·건기식", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "271560.KS", name: "오리온", desc: "제과", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "097950.KS", name: "CJ제일제당", desc: "식품·바이오", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "004170.KS", name: "신세계", desc: "백화점·면세", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "023530.KS", name: "롯데쇼핑", desc: "백화점·마트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "069960.KS", name: "현대백화점", desc: "백화점·면세", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "008770.KS", name: "호텔신라", desc: "면세점", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "139480.KS", name: "이마트", desc: "대형마트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "282330.KS", name: "BGF리테일", desc: "편의점 CU", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "007070.KS", name: "GS리테일", desc: "편의점 GS25·홈쇼핑", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "035420.KS", name: "NAVER", desc: "검색·커머스·AI", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "035720.KS", name: "카카오", desc: "플랫폼", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "018260.KS", name: "삼성SDS", desc: "IT 서비스·클라우드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "259960.KS", name: "크래프톤", desc: "게임 — 배틀그라운드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "036570.KS", name: "엔씨소프트", desc: "게임 — 리니지", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "251270.KS", name: "넷마블", desc: "게임", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "462870.KS", name: "시프트업", desc: "게임 — 스텔라블레이드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "352820.KS", name: "하이브", desc: "엔터 대장", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "035900.KS", name: "JYP Ent.", desc: "엔터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "041510.KS", name: "에스엠", desc: "엔터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "122870.KS", name: "와이지엔터테인먼트", desc: "엔터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "244580.KS", name: "KODEX 바이오",     desc: "한국 바이오 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "091170.KS", name: "KODEX 은행",       desc: "한국 은행주 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "449450.KS", name: "K-방산",         desc: "한국 방산 ETF — 한화에어로/LIG넥스원/KAI/현대로템", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "266420.KS", name: "KODEX 헬스케어",    desc: "한국 헬스케어 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "266410.KS", name: "KODEX 필수소비재",  desc: "한국 필수소비재 ETF — 음식료·생활필수품 방어주", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "228790.KS", name: "TIGER 화장품",      desc: "한국 화장품 ETF — 아모레퍼시픽/LG생활건강/코스맥스 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0190C0.KS", name: "RISE 피지컬AI",    desc: "RISE 현대차고정피지컬AI — 현대차 25% + 국내 피지컬AI 밸류체인(LG CNS·현대오토에버·두산로보틱스·레인보우로보틱스·에스피지). 미국 KOID 선행에 대응하는 한국 타깃", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "487240.KS", name: "KODEX AI전력핵심설비", desc: "AI 데이터센터 전력설비 ETF — 변압기·전선·발전기 등 전력기기 밸류체인", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "445290.KS", name: "KODEX 로봇",       desc: "한국 로봇 ETF — 레인보우로보틱스/두산로보틱스/에스피지 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "BOTZ", name: "로봇 ETF", desc: "Global X 로봇·AI ETF — 한국 로봇주 다음 날 상관 0.33(1년)·0.39(3개월), 미국 쪽 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "TER", name: "테라다인", desc: "Teradyne — 협동로봇(유니버설로봇)·반도체 테스트. 한국 로봇 다음 날 상관 0.17~0.22(엔비디아 다음)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0148J0.KS", name: "TIGER 코리아휴머노이드", desc: "한국 휴머노이드 로봇 산업 ETF — 로봇 ETF 중 거래대금 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "108490.KS", name: "로보티즈", desc: "로봇 액추에이터(다이나믹셀)·휴머노이드 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "277810.KS", name: "레인보우로보틱스", desc: "협동로봇·휴머노이드 — 삼성전자 최대주주", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "0038A0.KS", name: "KODEX 미국휴머노이드로봇", desc: "미국 휴머노이드 로봇 — 국내 상장, 하루 시차로 간밤 미국을 따라간다", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "091180.KS", name: "KODEX 자동차",     desc: "한국 자동차 ETF — 현대차/기아/현대모비스 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "102970.KS", name: "KODEX 증권",       desc: "한국 증권주 ETF — 미래에셋/삼성증권/키움 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "117680.KS", name: "KODEX 철강",       desc: "한국 철강 ETF — 포스코/현대제철 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "117460.KS", name: "KODEX 에너지화학",  desc: "한국 에너지·화학 ETF — LG화학/롯데케미칼/S-Oil 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "466920.KS", name: "SOL 조선TOP3플러스", desc: "한국 조선 ETF — HD현대중공업/삼성중공업/한화오션", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "433500.KS", name: "ACE 원자력TOP10", desc: "한국 원전 ETF — 두산에너빌리티/현대건설/대우건설 등 원전 밸류체인", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "266360.KS", name: "KODEX K콘텐츠",    desc: "한국 엔터·콘텐츠 ETF — 하이브/JYP/에스엠/CJ ENM", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "300950.KS", name: "KODEX 게임산업",   desc: "한국 게임 ETF — 크래프톤/엔씨소프트/넷마블 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "140700.KS", name: "KODEX 보험",       desc: "한국 보험 ETF — 삼성생명/삼성화재/DB손보 등", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "329200.KS", name: "TIGER 리츠부동산인프라", desc: "한국 리츠·부동산 ETF — 배당·금리인하 수혜", tier: "T0", sector: "dashboard", direction: "direct" },
  // 반도체 TOP2+ / HBM 테마 ETF — 삼성전자·SK하이닉스 집중
  { symbol: "395160.KS", name: "KODEX AI반도체TOP2플러스", desc: "삼성전자·SK하이닉스 집중 + AI반도체 밸류체인", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "395270.KS", name: "HANARO Fn K-반도체",   desc: "한국 반도체 대표 — 삼성·하이닉스 TOP2 비중", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0167A0.KS", name: "SOL AI반도체TOP2플러스", desc: "삼성전자·SK하이닉스 집중 + AI반도체", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0210A0.KS", name: "ACE K반도체TOP2+",    desc: "삼성전자·SK하이닉스 집중 반도체", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "442580.KS", name: "PLUS 글로벌HBM반도체",  desc: "글로벌 HBM 밸류체인 — 하이닉스·마이크론·엔비디아 등", tier: "T0", sector: "dashboard", direction: "direct" },
  // 반도체 소부장(소재·부품·장비)·공정 테마 ETF
  { symbol: "475300.KS", name: "SOL 반도체전공정",      desc: "반도체 전공정 소부장 ETF — 장비·소재 밸류체인", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "482030.KS", name: "KoAct 반도체&2차전지핵심소재", desc: "반도체·2차전지 핵심소재 액티브 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "476260.KS", name: "HANARO 반도체핵심공정주도주", desc: "반도체 핵심공정 주도주 ETF — 소부장 대표", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "455850.KS", name: "SOL AI반도체소부장",     desc: "AI반도체 소재·부품·장비 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "471990.KS", name: "KODEX AI반도체핵심장비",  desc: "AI반도체 핵심장비 ETF — 전공정 장비주", tier: "T0", sector: "dashboard", direction: "direct" },
  // ── 지수(미국) 페이지(옛 미국순환) — 국내 상장 미국 ETF(왼쪽) ➜ 미국 개별 종목(오른쪽) (2026-10-12)
  { symbol: "ALB", name: "앨버말", desc: "리튬 생산 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SQM", name: "SQM", desc: "칠레 리튬", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "QS", name: "퀀텀스케이프", desc: "전고체 배터리", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "FLNC", name: "플루언스", desc: "ESS(에너지 저장) — LG엔솔 셀 고객", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "EOSE", name: "이오스에너지", desc: "아연 기반 ESS", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "418660.KS", name: "TIGER 미국나스닥100레버리지(합성)", desc: "나스닥100 2배 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "476760.KS", name: "ACE 미국30년국채액티브", desc: "미국 장기국채(환노출) — 국내 상장, TLT 와 같은 방향", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0142D0.KS", name: "TIGER 미국AI데이터센터TOP4Plus", desc: "미국 AI 데이터센터 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "442320.KS", name: "RISE 글로벌원자력", desc: "원전·우라늄 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "481180.KS", name: "SOL 미국AI소프트웨어", desc: "미국 AI 소프트웨어 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "418670.KS", name: "TIGER 글로벌AI사이버보안", desc: "사이버보안 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "371450.KS", name: "TIGER 글로벌클라우드컴퓨팅INDXX", desc: "클라우드 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  // 업종별 칸 ETF 추가(사용자 2026-12-17 "추가할만한 ETF" → "전부") — 순자산 500억+ 테마 ETF
  { symbol: "388420.KS", name: "RISE 비메모리반도체액티브", desc: "비메모리·팹리스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "453950.KS", name: "TIGER TSMC파운드리밸류체인", desc: "파운드리 밸류체인 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "305540.KS", name: "TIGER 2차전지테마", desc: "2차전지 테마 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "462010.KS", name: "TIGER 2차전지소재Fn", desc: "2차전지 소재 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0209D0.KS", name: "KODEX 전고체배터리ESS TOP2플러스", desc: "전고체·ESS ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "422420.KS", name: "RISE 2차전지액티브", desc: "2차전지 액티브 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0101N0.KS", name: "RISE AI전력인프라", desc: "AI 전력 인프라 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "463050.KS", name: "TIME K바이오액티브", desc: "국내 바이오 액티브 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "203780.KS", name: "TIGER 미국나스닥바이오", desc: "미국 나스닥 바이오 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "484880.KS", name: "SOL 금융지주플러스고배당", desc: "금융지주 고배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "465580.KS", name: "ACE 미국빅테크TOP7 Plus", desc: "미국 빅테크 7 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "314250.KS", name: "KODEX 미국빅테크10(H)", desc: "미국 빅테크 10(환헤지) — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "469070.KS", name: "RISE AI&로봇", desc: "AI·로봇 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0053L0.KS", name: "TIGER 차이나휴머노이드로봇", desc: "중국 휴머노이드 로봇 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "421320.KS", name: "PLUS 우주항공", desc: "국내 우주항공 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "498270.KS", name: "KIWOOM 미국양자컴퓨팅", desc: "미국 양자컴퓨팅 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "475050.KS", name: "ACE KPOP포커스", desc: "K팝 엔터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0102A0.KS", name: "TIGER 미국AI소프트웨어TOP4Plus", desc: "미국 AI 소프트웨어 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0041D0.KS", name: "KODEX 미국AI소프트웨어TOP10", desc: "미국 AI 소프트웨어 10 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "367770.KS", name: "RISE 수소경제테마", desc: "수소 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "381170.KS", name: "TIGER 미국테크TOP10 INDXX", desc: "미국 빅테크 10 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0183J0.KS", name: "TIGER 미국우주테크", desc: "미국 우주 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0023A0.KS", name: "SOL 미국양자컴퓨팅TOP10", desc: "미국 양자컴퓨팅 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "458730.KS", name: "TIGER 미국배당다우존스", desc: "미국 배당·방어(SCHD형) — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "453640.KS", name: "KODEX 미국S&P500헬스케어", desc: "미국 헬스케어 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "453650.KS", name: "KODEX 미국S&P500금융", desc: "미국 금융 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "474800.KS", name: "KIWOOM 미국원유에너지기업", desc: "미국 석유 기업 — 국내 상장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "VRT", name: "버티브", desc: "데이터센터 전력·냉각", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "IREN", name: "아이렌", desc: "IREN — 비트코인 채굴 → AI GPU 클라우드·데이터센터", tier: "T0", sector: "dashboard", direction: "direct" },   // 데이터센터 탭(2026-11-12)
  { symbol: "CB", name: "처브", desc: "Chubb — 세계 최대 손해보험", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 교차 보강(2026-11-12)
  { symbol: "PGR", name: "프로그레시브", desc: "Progressive — 미국 자동차보험 1위권", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 교차 보강(2026-11-12)
  { symbol: "MET", name: "메트라이프", desc: "MetLife — 미국 생명보험", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 교차 보강(2026-11-12)
  { symbol: "APTV", name: "앱티브", desc: "Aptiv — 자동차 전장·배선 부품", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 교차 보강(2026-11-12)
  { symbol: "BWA", name: "보그워너", desc: "BorgWarner — 구동계·전기차 부품", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 교차 보강(2026-11-12)
  { symbol: "OLN", name: "올린", desc: "Olin — 윈체스터 탄약·화학", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 교차 보강(2026-11-12)
  { symbol: "ULTA", name: "얼타뷰티", desc: "Ulta Beauty — 미국 화장품 유통 1위", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 교차 보강(2026-11-12)
  { symbol: "053800.KS", name: "안랩", desc: "보안 소프트웨어(V3)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "263860.KS", name: "지니언스", desc: "네트워크 접근제어(NAC)·EDR", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "150900.KS", name: "파수", desc: "문서보안·AI 데이터 보안", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "136540.KS", name: "윈스테크넷", desc: "침입방지(IPS)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "042510.KS", name: "라온시큐어", desc: "인증·모바일 보안", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "067920.KS", name: "이글루코퍼레이션", desc: "보안관제(SIEM)·AI 보안", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "203650.KS", name: "드림시큐리티", desc: "인증·암호(양자내성암호)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "047560.KS", name: "이스트소프트", desc: "AI 휴먼·알약", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "304100.KS", name: "솔트룩스", desc: "AI·검색(생성형 AI)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "402030.KS", name: "코난테크놀로지", desc: "AI 검색·LLM", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "108860.KS", name: "셀바스AI", desc: "음성인식 AI", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "377480.KS", name: "마음AI", desc: "대화형·온디바이스 AI", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "041020.KS", name: "폴라리스오피스", desc: "오피스 SW·AI", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "093320.KS", name: "케이아이엔엑스", desc: "인터넷 연동(IX)·클라우드", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "079940.KS", name: "가비아", desc: "도메인·클라우드 호스팅", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "181710.KS", name: "NHN", desc: "NHN클라우드·게임", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "042000.KS", name: "카페24", desc: "쇼핑몰 구축 플랫폼·호스팅", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "211270.KS", name: "AP위성", desc: "위성통신 단말·위성 본체", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "189300.KS", name: "인텔리안테크", desc: "위성통신 안테나(저궤도)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "451760.KS", name: "컨텍", desc: "위성 지상국 서비스", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "474170.KS", name: "루미르", desc: "초소형 SAR 위성", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "356680.KS", name: "엑스게이트", desc: "양자암호 VPN", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "115500.KS", name: "케이씨에스", desc: "양자암호 통신 장비", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "0105D0.KS", name: "SOL 한국AI소프트웨어", desc: "국내 AI 소프트웨어 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0207G0.KS", name: "SOL 우주항공밸류체인", desc: "국내 우주항공 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "466930.KS", name: "SOL 자동차TOP3플러스", desc: "현대차·기아·현대모비스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "464600.KS", name: "SOL 자동차소부장Fn", desc: "자동차 부품 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "139220.KS", name: "TIGER 200 건설", desc: "코스피200 건설 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "139240.KS", name: "TIGER 200 철강소재", desc: "코스피200 철강·소재 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "227560.KS", name: "TIGER 200 생활소비재", desc: "필수소비재 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "266390.KS", name: "KODEX 경기소비재", desc: "경기소비재 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "365000.KS", name: "TIGER 인터넷TOP10", desc: "네이버·카카오 등 인터넷 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "228810.KS", name: "TIGER 미디어컨텐츠", desc: "미디어·엔터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "0222F0.KS", name: "마이티 AI데이터센터밸류체인", desc: "데이터센터 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "441540.KS", name: "HANARO Fn조선해운", desc: "조선·해운 ETF", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GM", name: "GM", desc: "제너럴모터스 — 미국 완성차", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "TM", name: "도요타", desc: "Toyota ADR — 일본 완성차", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "CAT", name: "캐터필러", desc: "Caterpillar — 중장비·건설기계", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "VMC", name: "벌컨머티리얼즈", desc: "Vulcan Materials — 골재·건설자재", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "COIN", name: "코인베이스", desc: "거래소·크립토", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "HOOD", name: "로빈후드", desc: "증권 앱·크립토", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "MSTR", name: "스트래티지", desc: "비트코인 보유 기업", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "PL", name: "플래닛랩스", desc: "지구관측 위성", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "QUBT", name: "퀀텀컴퓨팅", desc: "광자 양자컴퓨팅", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "JOBY", name: "조비", desc: "eVTOL(UAM)", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "ACHR", name: "아처", desc: "eVTOL(UAM)", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "KTOS", name: "크라토스", desc: "군용 드론", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "UPRO", name: "UPRO", desc: "S&P500 3배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "TNA", name: "TNA", desc: "러셀2000 3배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "FNGU", name: "FNGU", desc: "FANG+ 3배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "TSLL", name: "TSLL", desc: "테슬라 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "NVDL", name: "NVDL", desc: "엔비디아 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "AAPU", name: "AAPU", desc: "애플 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "MSFU", name: "MSFU", desc: "MS 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "AMZU", name: "AMZU", desc: "아마존 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "GGLL", name: "GGLL", desc: "구글 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "METU", name: "METU", desc: "메타 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "PLTU", name: "PLTU", desc: "팔란티어 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "CONL", name: "CONL", desc: "코인베이스 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "MSTU", name: "MSTU", desc: "스트래티지 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "IONX", name: "IONX", desc: "아이온큐 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "SQQQ", name: "SQQQ", desc: "나스닥100 −3배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "SOXS", name: "SOXS", desc: "반도체 −3배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "QLD", name: "QLD", desc: "나스닥100 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "SSO", name: "SSO", desc: "S&P500 2배", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "122630.KS", name: "KODEX 레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "233740.KS", name: "KODEX 코스닥150레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "123320.KS", name: "TIGER 레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "233160.KS", name: "TIGER 코스닥150 레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "243880.KS", name: "TIGER 200IT레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "494310.KS", name: "KODEX 반도체레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "488080.KS", name: "TIGER 반도체TOP10레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "462330.KS", name: "KODEX 2차전지산업레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "412570.KS", name: "TIGER 2차전지TOP10레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0080Y0.KS", name: "SOL 조선TOP3플러스레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0100K0.KS", name: "KODEX 방산TOP10레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "409820.KS", name: "KODEX 미국나스닥100레버리지(합성 H)", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "423920.KS", name: "TIGER 미국필라델피아반도체레버리지(합성)", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "225040.KS", name: "TIGER 미국S&P500레버리지(합성 H)", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "465610.KS", name: "ACE 미국빅테크TOP7 Plus레버리지(합성)", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "204480.KS", name: "TIGER 차이나CSI300레버리지(합성)", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "196030.KS", name: "ACE 일본TOPIX레버리지(H)", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0193T0.KS", name: "KODEX SK하이닉스단일종목레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0195S0.KS", name: "TIGER SK하이닉스단일종목레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0197W0.KS", name: "SOL SK하이닉스단일종목레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0194T0.KS", name: "ACE SK하이닉스단일종목레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0193W0.KS", name: "KODEX 삼성전자단일종목레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0195R0.KS", name: "TIGER 삼성전자단일종목레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0194M0.KS", name: "ACE 삼성전자단일종목레버리지", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "114800.KS", name: "KODEX 인버스", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "252670.KS", name: "KODEX 200선물인버스2X", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "251340.KS", name: "KODEX 코스닥150선물인버스", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0197X0.KS", name: "SOL SK하이닉스선물단일종목인버스2X", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "0193L0.KS", name: "PLUS 삼성전자선물단일종목인버스2X", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "409810.KS", name: "KODEX 미국나스닥100선물인버스(H)", desc: "레버리지·인버스 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "041190.KS", name: "우리기술투자", desc: "두나무(업비트) 지분", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "094480.KS", name: "갤럭시아머니트리", desc: "결제·코인", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "064260.KS", name: "다날", desc: "결제·코인", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "295310.KS", name: "에이치브이엠", desc: "우주 특수금속", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "033320.KS", name: "제이씨현시스템", desc: "드론 유통", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "475580.KS", name: "에이럭스", desc: "교육용 드론", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 빅테크·미래기술·레버리지 탭(사용자 2026-12-01)
  { symbol: "UBER", name: "우버", desc: "차량 호출·배달", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "ABNB", name: "에어비앤비", desc: "숙박 공유", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "BKNG", name: "부킹", desc: "온라인 여행", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "DASH", name: "도어대시", desc: "음식 배달", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "CPNG", name: "쿠팡", desc: "이커머스(미국 상장)", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "PYPL", name: "페이팔", desc: "간편결제", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "XYZ", name: "블록", desc: "결제(스퀘어·캐시앱)·비트코인", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "SOFI", name: "소파이", desc: "디지털 은행", tier: "T0", sector: "dashboard", direction: "direct" },   // 빅테크 탭(사용자 2026-12-01 "빅테크 더 없어")
  { symbol: "O", name: "리얼티인컴", desc: "월배당 리츠", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "MO", name: "알트리아", desc: "담배·고배당", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "T", name: "AT&T", desc: "통신·고배당", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "VYM", name: "VYM", desc: "미국 고배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "JEPI", name: "JEPI", desc: "S&P500 커버드콜 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "QYLD", name: "QYLD", desc: "나스닥100 커버드콜 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "IEF", name: "IEF", desc: "미국채 7~10년", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "SHY", name: "SHY", desc: "미국채 1~3년", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "HYG", name: "HYG", desc: "하이일드 회사채", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "446720.KS", name: "SOL 미국배당다우존스", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "402970.KS", name: "ACE 미국배당다우존스", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "489250.KS", name: "KODEX 미국배당다우존스", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "161510.KS", name: "PLUS 고배당주", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "466940.KS", name: "TIGER 은행고배당플러스TOP10", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "0105E0.KS", name: "SOL 코리아고배당", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "0052D0.KS", name: "TIGER 코리아배당다우존스", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "279530.KS", name: "KODEX 고배당주", desc: "배당 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "486290.KS", name: "TIGER 미국나스닥100타겟데일리커버드콜", desc: "커버드콜 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "441640.KS", name: "KODEX 미국배당커버드콜액티브", desc: "커버드콜 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "494300.KS", name: "KODEX 미국나스닥100데일리커버드콜OTM", desc: "커버드콜 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "458760.KS", name: "TIGER 미국배당다우존스타겟커버드콜2호", desc: "커버드콜 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "482730.KS", name: "TIGER 미국S&P500타겟데일리커버드콜", desc: "커버드콜 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "453850.KS", name: "ACE 미국30년국채액티브(H)", desc: "채권·금리 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "484790.KS", name: "KODEX 미국30년국채액티브(H)", desc: "채권·금리 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "329750.KS", name: "TIGER 미국달러단기채권액티브", desc: "채권·금리 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "0046A0.KS", name: "TIGER 미국초단기(3개월이하)국채", desc: "채권·금리 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "273130.KS", name: "KODEX 종합채권(AA-이상)액티브", desc: "채권·금리 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "488770.KS", name: "KODEX 머니마켓액티브", desc: "채권·금리 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "459580.KS", name: "KODEX CD금리액티브(합성)", desc: "채권·금리 ETF", tier: "T0", sector: "dashboard", direction: "direct" },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "088980.KS", name: "맥쿼리인프라", desc: "인프라 펀드·고배당", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 배당·채권 탭 4칸(사용자 2026-12-01)
  { symbol: "F", name: "포드", desc: "완성차", tier: "T0", sector: "dashboard", direction: "direct" },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "RIVN", name: "리비안", desc: "전기 픽업·SUV", tier: "T0", sector: "dashboard", direction: "direct" },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "MBLY", name: "모빌아이", desc: "자율주행 칩", tier: "T0", sector: "dashboard", direction: "direct" },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "GT", name: "굿이어", desc: "타이어", tier: "T0", sector: "dashboard", direction: "direct" },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "003620.KS", name: "KG모빌리티", desc: "완성차(SUV)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "010690.KS", name: "화신", desc: "차체 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "005850.KS", name: "에스엘", desc: "램프", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "200880.KS", name: "서연이화", desc: "내장 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "015750.KS", name: "성우하이텍", desc: "차체 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "161390.KS", name: "한국타이어앤테크놀로지", desc: "타이어", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "073240.KS", name: "금호타이어", desc: "타이어", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "002350.KS", name: "넥센타이어", desc: "타이어", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "097520.KS", name: "엠씨넥스", desc: "차량용 카메라", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "424960.KS", name: "스마트레이더시스템", desc: "4D 이미징 레이더", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "086280.KS", name: "현대글로비스", desc: "완성차 물류", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 자동차 탭 4칸(사용자 2026-12-01)
  { symbol: "MDLZ", name: "몬델리즈", desc: "과자·스낵(오레오)", tier: "T0", sector: "dashboard", direction: "direct" },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "PM", name: "필립모리스", desc: "담배·궐련형 전자담배", tier: "T0", sector: "dashboard", direction: "direct" },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "280360.KS", name: "롯데웰푸드", desc: "제과·빙과", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "017810.KS", name: "풀무원", desc: "식품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "005610.KS", name: "삼립", desc: "제빵·식품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "267980.KS", name: "매일유업", desc: "유제품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "136480.KS", name: "하림", desc: "육계", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "051500.KS", name: "CJ프레시웨이", desc: "식자재 유통", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "000080.KS", name: "하이트진로", desc: "주류", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "005300.KS", name: "롯데칠성", desc: "음료·주류", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "026960.KS", name: "동서", desc: "커피(맥심)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "037710.KS", name: "광주신세계", desc: "백화점", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "031430.KS", name: "신세계인터내셔날", desc: "패션·화장품 유통", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 소비·유통 탭 4칸(사용자 2026-12-01)
  { symbol: "FLR", name: "플루어", desc: "플랜트·인프라 EPC", tier: "T0", sector: "dashboard", direction: "direct" },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "MLM", name: "마틴마리에타", desc: "골재·시멘트", tier: "T0", sector: "dashboard", direction: "direct" },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "DE", name: "디어", desc: "농기계·건설기계", tier: "T0", sector: "dashboard", direction: "direct" },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "002150.KS", name: "도화엔지니어링", desc: "건설 설계·엔지니어링", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "013580.KS", name: "계룡건설", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "009410.KS", name: "태영건설", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "002990.KS", name: "금호건설", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "003070.KS", name: "코오롱글로벌", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "005960.KS", name: "동부건설", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "004960.KS", name: "한신공영", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "035890.KS", name: "서희건설", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "010780.KS", name: "아이에스동서", desc: "건설·콘크리트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "001470.KS", name: "삼부토건", desc: "중견 건설", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "300720.KS", name: "한일시멘트", desc: "시멘트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "183190.KS", name: "아세아시멘트", desc: "시멘트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "038500.KS", name: "삼표시멘트", desc: "시멘트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "004980.KS", name: "성신양회", desc: "시멘트", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "023410.KS", name: "유진기업", desc: "레미콘", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "002380.KS", name: "KCC", desc: "도료·건자재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "108670.KS", name: "LX하우시스", desc: "창호·바닥재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "007210.KS", name: "벽산", desc: "단열재", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "267270.KS", name: "HD건설기계", desc: "굴삭기·건설기계", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "241560.KS", name: "두산밥캣", desc: "소형 건설기계", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "036890.KS", name: "진성티이씨", desc: "건설기계 부품", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "017800.KS", name: "현대엘리베이터", desc: "엘리베이터", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 건설 탭 4칸(사용자 2026-12-01)
  { symbol: "NUE", name: "뉴코어", desc: "Nucor — 미국 철강", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "FCX", name: "프리포트맥모란", desc: "Freeport-McMoRan — 구리·금", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "DOW", name: "다우", desc: "Dow — 화학", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "WMT", name: "월마트", desc: "Walmart — 유통", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "COST", name: "코스트코", desc: "Costco — 창고형 유통", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "RBLX", name: "로블록스", desc: "Roblox — 게임 플랫폼", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "TTWO", name: "테이크투", desc: "Take-Two — GTA·2K 게임", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭 — EA 상장폐지(2026-08)로 바꿈(2026-11-23)
  { symbol: "DIS", name: "디즈니", desc: "Disney — 미디어·콘텐츠", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "SPOT", name: "스포티파이", desc: "Spotify — 음악 스트리밍", tier: "T0", sector: "dashboard", direction: "direct" },   // 업종 탭(2026-11-12)
  { symbol: "TT", name: "트레인", desc: "Trane — 데이터센터 냉각·공조(칠러)", tier: "T0", sector: "dashboard", direction: "direct" },   // 데이터센터 탭(2026-11-11)
  { symbol: "JCI", name: "존슨컨트롤즈", desc: "Johnson Controls — 건물·데이터센터 냉각", tier: "T0", sector: "dashboard", direction: "direct" },   // 데이터센터 탭(2026-11-11)
  { symbol: "SMCI", name: "슈퍼마이크로", desc: "Super Micro — AI 서버·랙", tier: "T0", sector: "dashboard", direction: "direct" },   // 데이터센터 탭(2026-11-11)
  { symbol: "033100.KS", name: "제룡전기", desc: "변압기", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 데이터센터 탭(2026-11-11)
  { symbol: "066570.KS", name: "LG전자", desc: "칠러·HVAC — 데이터센터 냉각", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 데이터센터 탭(2026-11-11)
  { symbol: "053080.KS", name: "케이엔솔", desc: "데이터센터·클린룸 냉각", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 데이터센터 탭(2026-11-11)
  { symbol: "064400.KS", name: "LG씨엔에스", desc: "클라우드·데이터센터 운영", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 데이터센터 탭(2026-11-11)
  { symbol: "030200.KS", name: "KT", desc: "데이터센터(KT클라우드)·통신", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 데이터센터 탭(2026-11-11)
  { symbol: "017670.KS", name: "SK텔레콤", desc: "AI 데이터센터·통신", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 데이터센터 탭(2026-11-11)
  { symbol: "032640.KS", name: "LG유플러스", desc: "데이터센터(IDC)·통신", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },   // 데이터센터 탭(2026-11-11)
  { symbol: "ETN", name: "이튼", desc: "전력 관리·배전", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CEG", name: "컨스텔레이션", desc: "원전 발전사 — AI 전력 계약", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ANET", name: "아리스타", desc: "데이터센터 네트워크 스위치", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CRDO", name: "크레도", desc: "고속 연결 칩·케이블", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "EQIX", name: "에퀴닉스", desc: "데이터센터 리츠 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "DLR", name: "디지털리얼티", desc: "데이터센터 리츠", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SMR", name: "뉴스케일", desc: "소형모듈원전(SMR)", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "BWXT", name: "BWXT", desc: "원자로·핵연료 부품", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CRWD", name: "크라우드스트라이크", desc: "클라우드 보안 1위", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "PANW", name: "팔로알토", desc: "네트워크·클라우드 보안", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ZS", name: "지스케일러", desc: "제로트러스트 보안", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "FTNT", name: "포티넷", desc: "방화벽·보안 장비", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NET", name: "클라우드플레어", desc: "엣지 네트워크·보안", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SNOW", name: "스노우플레이크", desc: "클라우드 데이터 플랫폼", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "DDOG", name: "데이터독", desc: "클라우드 모니터링", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "MDB", name: "몽고DB", desc: "클라우드 DB", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SHOP", name: "쇼피파이", desc: "전자상거래 플랫폼", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ISRG", name: "인튜이티브서지컬", desc: "수술 로봇", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "SYM", name: "심보틱", desc: "물류 자동화 로봇", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "RKLB", name: "로켓랩", desc: "소형 발사체·위성", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "RDW", name: "레드와이어", desc: "우주 태양전지판(펼침형 배열)·우주 인프라", tier: "T0", sector: "dashboard", direction: "direct" },   // 친환경 탭 우주태양광 칸(2026-11-30)
  { symbol: "ASTS", name: "AST스페이스", desc: "위성 직접 통신", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LUNR", name: "인튜이티브머신스", desc: "달 착륙선", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "IONQ", name: "아이온큐", desc: "이온트랩 양자컴퓨터", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "RGTI", name: "리게티", desc: "초전도 양자컴퓨터", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "QBTS", name: "디웨이브", desc: "양자 어닐링", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "KO", name: "코카콜라", desc: "음료 — 대표 방어주", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "PEP", name: "펩시코", desc: "음료·스낵", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "PG", name: "P&G", desc: "생활용품 — 대표 방어주", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "VZ", name: "버라이즌", desc: "통신 — 고배당", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LLY", name: "일라이릴리", desc: "비만치료제 — 헬스케어 대장", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "UNH", name: "유나이티드헬스", desc: "건강보험", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "JNJ", name: "J&J", desc: "제약·의료기기", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "ABBV", name: "애브비", desc: "제약 — 고배당", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "JPM", name: "JP모건", desc: "미국 1위 은행", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "BAC", name: "뱅크오브아메리카", desc: "대형 은행", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GS", name: "골드만삭스", desc: "투자은행", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "V", name: "비자", desc: "결제 네트워크", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "XOM", name: "엑슨모빌", desc: "석유 메이저", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "CVX", name: "셰브론", desc: "석유 메이저", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "COP", name: "코노코필립스", desc: "원유 생산", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "LMT", name: "록히드마틴", desc: "전투기·미사일", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "NOC", name: "노스롭그루먼", desc: "폭격기·우주", tier: "T0", sector: "dashboard", direction: "direct" },
  { symbol: "GD", name: "제너럴다이내믹스", desc: "전차·잠수함", tier: "T0", sector: "dashboard", direction: "direct" },
  // KRX 정기변경(2026-12-11 적용) — 업종별 KRX(26.12월) 탭에만 있는 종목(사용자 2026-11-20). 다음 정기변경 때 이 묶음을 갈아 끼운다
  { symbol: "001740.KS", name: "SK네트웍스", desc: "KOSPI200 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "002960.KS", name: "한국쉘석유", desc: "KOSPI200 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "004800.KS", name: "효성", desc: "KOSPI200 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "005440.KS", name: "현대지에프홀딩스", desc: "KOSPI200 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "031210.KS", name: "서울보증보험", desc: "KOSPI200 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "178920.KS", name: "PI첨단소재", desc: "KOSPI200 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "001680.KS", name: "대상", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "002030.KS", name: "아세아", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "006650.KS", name: "대한유화", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "009240.KS", name: "한샘", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "0220W0.KS", name: "한화머시너리앤서비스홀딩스", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "069260.KS", name: "TKG휴켐스", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "071320.KS", name: "지역난방공사", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "456040.KS", name: "OCI", desc: "KOSPI200 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "347700.KS", name: "스피어", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "031330.KS", name: "에스에이엠티", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "388210.KS", name: "씨엠티엑스", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "027360.KS", name: "아주IB투자", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "127120.KS", name: "제이에스링크", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "458870.KS", name: "씨어스", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "491000.KS", name: "리브스메드", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "476830.KS", name: "알지노믹스", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "086450.KS", name: "동국제약", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "115180.KS", name: "큐리언트", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "397030.KS", name: "에이프릴바이오", desc: "KOSDAQ150 편입 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "253590.KS", name: "네오셈", desc: "KOSDAQ150 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "272290.KS", name: "이녹스첨단소재", desc: "KOSDAQ150 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "025320.KS", name: "시노펙스", desc: "KOSDAQ150 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "358570.KS", name: "지아이이노베이션", desc: "KOSDAQ150 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "082270.KS", name: "젬백스", desc: "KOSDAQ150 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
  { symbol: "194480.KS", name: "데브시스터즈", desc: "KOSDAQ150 편출 예정(2026-12-11)", tier: "T0", sector: "dashboard", direction: "direct", krStock: true },
];

export const ETFS_BY_SECTOR: Record<string, string[]> = {};

// KR ETF 이름 — Toss API 가 name 을 반환 안 해 하드코딩
export const ETF_NAMES: Record<string, string> = {};

export const SECTOR_EMOJI: Record<string, string> = {
  반도체: "🔧", 방산: "🛡️", 중공업: "🚢", 리츠: "🏢",
  에너지: "⚡", 자동차: "🚗", 건설: "🏗️", 금융: "💰",
  플랫폼: "📱", 바이오: "🧬", 로봇: "🤖", 한국지수: "🇰🇷",
};

// 섹터 표시 순서 (전체 통합 — 모두 T0 대시보드로)
export const SECTOR_ORDER: string[] = [];

// yasun.gg 에서 가져오는 야선 가상 심볼 — Yahoo 배치에서 제외해야 함
const YASUN_VIRTUAL = new Set<string>(["^KS200N", "^KQ150N"]);

// 모든 Yahoo 심볼 한 번에 fetch 하기 위한 평탄화 (현물 + 선물)
// 24시간(어제+오늘 5분봉) 카드 차트를 야후 spark 로 받을 심볼 — PC·모바일이 같은 목록을 쓴다(한 벌).
//   빼는 것: 한국 종목·ETF(.KS — 토스 분봉), 하이퍼리퀴드 무기한(-PERP), 야간선물(yasun), 그리고
//   야후에 분봉이 없는 가상 심볼 — 메모리 현물(=ML, 일·주 단위)·CNN 공포탐욕·V-KOSPI(CNBC 일봉)·
//   미 2년물·TIPS(토스 당일 봉)·리튬/니켈(시나 분봉 — api.fetchSinaMetalDay). 점검 2026-10-21·10-30.
const NO_INTRADAY = new Set(["CNNFG", "HYSPREAD", "VKOSPI", "^US2Y", "^TIPS10"]);
export const DAY_SPARK_SYMBOLS: string[] = [...new Set(US_PAIRS.flatMap(p => [p.symbol, p.future ?? ""]))]
  .filter(s => s && !/\.KS$/.test(s) && !/-PERP$/.test(s) && !/=ML$/.test(s) && !YASUN_VIRTUAL.has(s) && !NO_INTRADAY.has(s));

export function allYahooSymbols(): { symbol: string; name: string }[] {
  const result: { symbol: string; name: string }[] = [];
  for (const p of US_PAIRS) {
    if (YASUN_VIRTUAL.has(p.symbol)) continue;   // yasun 별도 fetch
    result.push({ symbol: p.symbol, name: p.name });
    if (p.future) {
      result.push({ symbol: p.future, name: `${p.name}(선물)` });
    }
  }
  return result;
}

// 모든 KR ETF 6자리 코드
export function allKrEtfTickers(): string[] {
  const set = new Set<string>();
  for (const arr of Object.values(ETFS_BY_SECTOR)) {
    for (const t of arr) set.add(t);
  }
  return Array.from(set);
}
