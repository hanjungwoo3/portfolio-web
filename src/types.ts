// 데스크톱 v2 holdings.json 스키마 호환
export interface Stock {
  ticker: string;
  name: string;
  shares: number;
  avg_price: number;
  invested?: number;
  buy_date?: string;
  market?: string;
  account?: string;
  // 어디서 온 보유인가 — "toss" = 토스 Open API 연동으로 가져온 행(잠금: 수정·삭제·매수·매도 불가, 갱신 때 토스 값으로 교체).
  //   손으로 넣은 행은 미설정. ★ Drive normalize(syncManager) 에 포함돼 있다 — 빠지면 동기화에서 조용히 사라진다.
  source?: string;
  // 합산(내주식) 전용 — 매수일이 섞인 보유의 '오늘' 손익을 보유분별로 계산하기 위한 분리값.
  // 일반 행은 미설정(카드/합계가 buy_date 로 당일 여부 판정). 합산 시에만 채워짐.
  todayShares?: number;   // 이 중 '오늘' 매수한 주식 수
  todayCost?: number;     // 그 오늘 매수분의 매입원가 합 (avg_price × shares)
}

export interface Price {
  foreignOpen?: boolean;  // 미국 외 해외 종목(야후) — 지금 현지 정규장이 열려 있나. false = 마감·휴장(카드 흐림)
  ticker: string;
  price: number;
  base: number;        // "어제대비" 표시용 — 비거래일엔 price 와 동일 (= 0)
  prevClose: number;   // 직전 거래일 종가 — 색상 결정용 (비거래일 보정 영향 없음)
  open: number;
  volume: number;
  trade_date: string;
  trade_dt?: string;
  high?: number;       // 오늘 고가
  low?: number;        // 오늘 저가
  lastHigh?: number;   // 마지막 거래일 고가·저가·거래량 — 장 전엔 high/low/volume 을 비우지만 이건 남긴다(관심종목 표 1일봉)
  lastLow?: number;
  lastVolume?: number;
  singlePrice?: boolean; // 시간외 단일가 여부 (KRX/NXT 단일가 매매 중) — "(단일가)" 라벨용
  afterSinglePrice?: number; // 시간외 단일가 예상체결가(원) — KRX 시간외 단일가(16:00~18:00). 어제종가 대비로 표시
  krxSuspended?: boolean; // KRX 거래 불가(마감/정지)
  nxtSuspended?: boolean; // NXT 거래 불가(마감/정지) — 둘 다 true 면 거래 불가 = 마감
  high52w?: number;    // 52주(1년) 최고가
  low52w?: number;     // 52주(1년) 최저가
  usRegClose?: number; // 미국 정규장 마감가(원화) — 애프터장에도 고정. 지수창 마감 책갈피용
  usRegPct?: number;   // 정규장 마감가의 전일 종가 대비 등락률(%) — 지수창과 동일
  priceUsd?: number;   // 달러 보조표기(현재가 달러) — 미국 보유(토스 원화 환산분의 달러값)
  currency?: "KRW" | "USD"; // 미국 보유 통화 — 토스 원화경로=KRW, Yahoo 폴백=USD
  priceNative?: number;     // 현지통화 보조표기(현재가) — 미국 외 해외 구성종목(원화 환산분의 현지값)
  nativeCurrency?: string;  // 현지통화 코드 "JPY" | "EUR" | "GBp"(펜스!) | "SEK" …
  fxSymbol?: string;        // 찾아낸 상장 심볼(6857.T / BA.L) — 이름 매칭이 틀렸는지 카드에서 눈으로 확인
  freshTime?: number;  // 마지막 실측 체결 unix초 — 미국 보유 정체(흐림) 판정용
}

// 토스 수급 — 데스크톱 v2 fetch_investor_flow 와 동일 키
export interface Investor {
  date?: string;
  개인: number;
  외국인: number;        // 순매수량
  기관: number;
  연기금: number;
  금융투자: number;
  투신: number;
  사모: number;
  보험: number;
  은행: number;
  기타금융: number;
  기타법인: number;
  외국인비율: number;    // 보유율 %
  갱신?: string;         // 토스 updatedAt — 오늘 행은 장중 KRX 잠정치(하루 몇 번 갱신)
  개인있음?: boolean;    // 토스 hasIndividual — 장중엔 false(개인은 장 마감 뒤에만)
  // 그 날 종가 — 토스가 수량만 주므로 금액(억원) 표시는 이걸로 환산한다(수량 × 종가).
  종가?: number;
  // 개인·외국인·기관 [매수 수량, 매도 수량] — 토스만 준다(나머지 투자자는 매도 칸이 없다). 순매수만으론 안 보이는
  //   '얼마나 사고 얼마나 팔았나'(손바뀜)를 호버 표에 같이 보여 준다(사용자 요청 2026-10-22). 장중 개인은 0(잠정치).
  매수매도?: Partial<Record<"개인" | "외국인" | "기관", [number, number]>>;
}

export interface Consensus {
  target?: number;       // 목표주가
  opinion?: string;      // 투자의견 텍스트
  score?: number;        // 1.0~5.0 (5=강력매수)
}

// 종목별 메모 — ticker 기준 (계좌 무관, 같은 종목 여러 그룹에 있어도 메모는 1개 공유)
export type MemoColor = "red" | "yellow" | "green" | "blue" | "purple" | "gray";

// 목표가/손절가의 % 환산 기준 가격 — 다이얼로그 표시용 (저장값은 항상 절대가격)
export type MemoPriceBasis = "current" | "avg";

export interface Memo {
  ticker: string;            // PK
  text?: string;             // 자유 텍스트 (최대 2000자)
  targetPrice?: number;      // 목표가 (양수, 절대가격) — 보유 종목 매도 목표
  stopPrice?: number;        // 손절가 (양수, 절대가격) — 보유 종목 손절 기준
  entryPrice?: number;       // 기대가 (양수, 절대가격) — 미보유/관심 종목의 매수 희망가
  priceBasis?: MemoPriceBasis;  // % 입력 시 사용한 기준 — 없으면 "current" 로 동작
  tag?: string;              // 짧은 라벨 (최대 12자)
  color?: MemoColor;         // 색상 라벨
  updatedAt: string;         // ISO 8601
}
