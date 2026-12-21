# 🍽️ 역 주변 맛집 (담당: 김정우)

서울 지하철역 + 테마를 고르면 역 반경 안의 식당을 추천합니다. 데이터는 **카카오 로컬 API**(키워드 검색)에서 가져옵니다.

## 화면

| 주소 | 내용 |
|---|---|
| `/places/` | 역 검색(자동완성) → 테마·거리 선택 → 식당 목록 (카카오맵·네이버 지도·공유하기 버튼) |
| `/places/?station=삼각지&theme=izakaya&radius=600` | 다른 기능에서 결과 화면으로 바로 보내기 |

## API (다른 기능에서 결과만 쓰고 싶을 때)

| 주소 | 설명 |
|---|---|
| `GET /api/places/themes` | 테마 목록 `{ themes: [{id, label, emoji}], radii: [300, 600, 1000] }` |
| `GET /api/places/stations?q=삼각` | 서울 지하철역 검색 `{ stations: [{ name: '삼각지', lines: ['4호선','6호선'], x, y }] }` |
| `GET /api/places/recommend?station=삼각지&theme=izakaya&radius=600&limit=15` | 추천 결과 `{ station, theme, radius, places: [{ id, name, category, distance(m), address, phone, x, y, kakaoUrl, naverUrl }] }` |

- `station` 은 '삼각지', '삼각지역' 모두 됩니다. 서울 소재 역만 찾습니다.
- `theme` 을 빼면 '전체'(맛집 검색)입니다.
- 결과 순서: 검색 정확도 순위 + 여러 검색어에 함께 걸린 곳 우대 + 역에서 가까운 곳 우대.

## 테마 (임시)

`lib/themes.js` 에 있습니다. **박수린 매니저님 여정 설문 선택지가 정해지면 그에 맞춰 바꿀 예정**입니다.
테마마다 검색어(`queries`)를 1~3개 두고, 검색어 하나당 카카오 API를 1번 부릅니다.

## 설정 (Railway Variables)

- `KAKAO_REST_API_KEY` — 카카오 로그인과 같은 키. 없으면 화면에 '준비 중'으로 표시
- 카카오 디벨로퍼스에서 해당 앱의 **카카오맵(로컬 API) 사용 설정**이 켜져 있어야 합니다.

## 호출량 절약

- 같은 역·테마·거리 결과는 서버 메모리에 6시간 보관(서버 재시작 시 초기화)
- IP당 1분 60회 제한
