// 테마 → 카카오 검색어 연결표
// ⚠️ 임시 목록입니다. 박수린 매니저님 여정 설문의 선택지가 정해지면 그에 맞춰 바꿉니다.
//   id       : 다른 기능에서 넘겨줄 값 (예: /places/?theme=izakaya)
//   queries  : 역 주변에서 검색할 단어 (단어마다 카카오 API 1회 호출, 2~3개 권장)
//   category : FD6 음식점 / CE7 카페
//   include  : (선택) 카카오 분류(category_name)에 이 글자가 있어야 통과 — 엉뚱한 결과 거르기
const THEMES = [
  { id: 'korean', label: '한식·노포', emoji: '🍲', queries: ['한식', '노포', '백반'], category: 'FD6', include: /한식/ },
  { id: 'meat', label: '고기·구이', emoji: '🥩', queries: ['고기', '삼겹살', '갈비'], category: 'FD6', include: /육류|고기|갈비|삼겹|곱창|돼지|소고기|한식/ },
  { id: 'seafood', label: '해산물·회', emoji: '🐟', queries: ['횟집', '해산물'], category: 'FD6', include: /해물|생선|회|조개|해산물|일식/ },
  { id: 'izakaya', label: '이자카야·사케', emoji: '🏮', queries: ['이자카야', '사케'], category: 'FD6', include: /일식|술집|이자카야|요리주점/ },
  { id: 'wine', label: '와인바', emoji: '🍷', queries: ['와인바', '와인'], category: 'FD6', include: /술집|와인|양식|바/ },
  { id: 'cocktail', label: '칵테일·위스키', emoji: '🥃', queries: ['칵테일바', '위스키바'], category: 'FD6', include: /술집|바/ },
  { id: 'pub', label: '호프·펍', emoji: '🍺', queries: ['호프', '펍', '맥주'], category: 'FD6', include: /술집|호프|맥주|치킨|펍/ },
  { id: 'chinese', label: '중식', emoji: '🥟', queries: ['중식', '중국집', '양꼬치'], category: 'FD6', include: /중식|중국/ },
  { id: 'western', label: '양식·파스타', emoji: '🍝', queries: ['파스타', '양식', '스테이크'], category: 'FD6', include: /양식|이탈리안|스테이크|레스토랑/ },
  { id: 'cafe', label: '카페·디저트', emoji: '☕', queries: ['카페', '디저트'], category: 'CE7' },
];

const ALL = { id: 'all', label: '전체', emoji: '🍽️', queries: ['맛집'], category: 'FD6' };

const byId = id => (id === 'all' || !id ? ALL : THEMES.find(t => t.id === id) || null);
const publicList = () => [ALL, ...THEMES].map(({ id, label, emoji }) => ({ id, label, emoji }));

module.exports = { THEMES, byId, publicList };
