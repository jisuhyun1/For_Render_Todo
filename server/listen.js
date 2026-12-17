// 서버를 어느 주소에서 받을지 정합니다.
//
// * 내 컴퓨터(기본): IPv4(127.0.0.1)와 IPv6(::1) localhost 둘 다. 바깥(같은 와이파이의 다른 기기)에서는 못 들어옵니다.
//   Windows 브라우저는 localhost를 ::1로 먼저 찾는 경우가 많아서, 127.0.0.1만 열면 "안 열림"이 될 수 있습니다.
// * 배포(Render 등): 0.0.0.0. 클라우드는 바깥에서 들어온 요청을 서버로 넘겨 주므로 모든 주소에서 받아야 합니다.
//   Render는 RENDER 환경변수를 스스로 넣어 주므로 따로 설정하지 않아도 됩니다. 다른 곳에서는 HOST=0.0.0.0을 넣으면 됩니다.
export function hostsToListen(env = process.env) {
  if (env.HOST) return [env.HOST];
  if (env.RENDER) return ['0.0.0.0'];
  return ['127.0.0.1', '::1'];
}

function fail(port, err) {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[실행 오류] ${port}번 포트를 다른 프로그램이 쓰고 있습니다. 이미 켜 둔 서버를 끄거나 .env의 PORT를 바꿔 주세요.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
}

function listenOn(app, port, host) {
  return new Promise((resolve) => {
    const server = app.listen(port, host);
    server.once('listening', () => resolve(server));
    server.once('error', (err) => {
      // IPv6가 꺼진 컴퓨터면 ::1은 건너뜁니다.
      if (host === '::1' && ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(err.code)) return resolve(null);
      fail(port, err);
    });
  });
}

export async function startServer(app, port, { label, onClose } = {}) {
  const hosts = hostsToListen();
  const servers = [];
  for (const host of hosts) {
    const server = await listenOn(app, port, host);
    if (server) servers.push(server);
  }
  console.log(`${label}: http://localhost:${port}  (받는 주소: ${hosts.join(', ')})`);

  const shutdown = () => {
    let left = servers.length;
    for (const s of servers) {
      s.close(() => {
        if (--left === 0) {
          onClose?.();
          process.exit(0);
        }
      });
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return servers;
}
