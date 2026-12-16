// 내 컴퓨터에서만 접속되게 띄웁니다: IPv4(127.0.0.1)와 IPv6(::1) localhost 둘 다.
// Windows 브라우저는 localhost를 ::1로 먼저 찾는 경우가 많아서, 127.0.0.1만 열면 "안 열림"이 될 수 있습니다.
// 0.0.0.0처럼 바깥(같은 와이파이의 다른 기기)에서 들어올 수 있는 주소에는 열지 않습니다.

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

export async function listenLocal(app, port, { label, onClose } = {}) {
  const servers = [await listenOn(app, port, '127.0.0.1'), await listenOn(app, port, '::1')].filter(Boolean);
  console.log(`${label}: http://localhost:${port}`);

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
