# XR Session Lab

[플레이그라운드 열기](https://sonnypyo.github.io/xr-session-lab/)에서 헤드셋 없이 세션 전환과 추적 손실을 재현합니다. 동작은 브라우저 시뮬레이션이며 실기기 검증은 별도로 필요합니다.

1. **Reproduce bug**를 누르면 종료된 세션의 이미지 콜백이 새 장면을 주황색으로 바꿉니다.
2. **Run with guard**로 같은 순서를 반복하면 현재 세션에 속한 콜백만 처리합니다.
3. **Left eye**로 왼쪽 표시 영역만 가립니다. **Lose tracking**으로 포즈가 없는 프레임을 보내고 **Restore tracking**으로 복구합니다.
4. **Export JSON**으로 최근 80개 이벤트를 저장할 수 있습니다.

Node.js 22 이상과 Playwright 페이지가 있는 테스트 프로젝트에서 설치하세요.

```sh
npm install --save-dev --ignore-scripts https://github.com/sonnypyo/xr-session-lab/releases/download/v0.1.1/xr-session-lab-0.1.1.tgz
```

```js
import { createXRSessionLab } from 'xr-session-lab';

const xr = await createXRSessionLab(page);
await xr.start({ mode: 'stereo' });
await xr.loseTracking();
await xr.restoreTracking();
await xr.end();
```

기본 설정은 기존 XR 제공자를 유지합니다. 앱의 렌더링 루프에 `window.__xrSessionLab.session`을 전달하세요. 전체 예제와 초기 주입 방법은 [영문 문서](README.md)를 참조하세요. Chrome이 설치된 환경에서 저장소를 내려받아 `npm ci --ignore-scripts`와 `npm test`로 회귀 검사를 실행할 수 있습니다.

개발 브랜치에서는 `dispose()`를 여러 번 호출해도 안전합니다. 종료한 뒤에는 컨트롤러를 새로 연결하세요. 이전 세션을 공유하던 컨트롤러가 새 세션을 종료할 수 없습니다.

프레임 또는 마스크 콜백 도중 세션이 바뀌면 이전 기록에는 원래 세션 번호가 남고 새 세션은 0프레임으로 시작합니다. 중첩된 flush 호출도 같은 콜백을 두 번 실행하지 않습니다.

[기여 안내](CONTRIBUTING.md) · [MIT](LICENSE)
