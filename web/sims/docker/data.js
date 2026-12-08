/* Docker simulator — the registry's images and the sample project (data only).
 * Sizes and layer lists are representative of the official images, not a copy of their current state. */
import { hash7 } from 'simulatorium/shell.js';

const MB = 1e6;
export const id12 = (s) => hash7(s, 12);
export const id64 = (s) => [0, 1, 2, 3].map((i) => hash7(s + '#' + i, 16)).join('');

/** layers built one upon the other: the name of a layer depends on everything beneath it, so equal beginnings are shared */
export function chain(steps, parent = '') { let p = parent; return steps.map(([by, size, files]) => { const id = id12(p + '|' + by); p = id; return { id, by, size, files: files || {} }; }); }
const on = (base, steps) => [...base, ...chain(steps, base[base.length - 1].id)];
const dirs = (...d) => Object.fromEntries(d.map((x) => [x + '/', '']));
const ROOT = dirs('/bin', '/dev', '/etc', '/home', '/lib', '/proc', '/root', '/sys', '/tmp', '/usr', '/var');

export const NGINX_PAGE = `<!DOCTYPE html>
<html>
<head><title>Welcome to nginx!</title></head>
<body>
<h1>Welcome to nginx!</h1>
<p>If you see this page, the nginx web server is installed and working.</p>
</body>
</html>
`;
const NGINX_FILES = { '/usr/share/nginx/html/index.html': NGINX_PAGE, '/usr/share/nginx/html/50x.html': '<h1>An error occurred.</h1>\n', '/etc/nginx/nginx.conf': 'worker_processes auto;\nevents { worker_connections 1024; }\nhttp { include /etc/nginx/conf.d/*.conf; }\n', '/etc/nginx/conf.d/default.conf': 'server {\n    listen       80;\n    location / {\n        root   /usr/share/nginx/html;\n        index  index.html;\n    }\n}\n' };

const DEBIAN = chain([['ADD rootfs.tar.xz / # debian bookworm-slim', 74.8 * MB, { ...ROOT, '/etc/os-release': 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\n' }]]);
const ALPINE = chain([['ADD alpine-minirootfs-3.20.3-x86_64.tar.gz /', 7.8 * MB, { ...ROOT, '/etc/os-release': 'PRETTY_NAME="Alpine Linux v3.20"\nID=alpine\n' }]]);

const image = (repo, tags, layers, cfg, days) => ({ repo, tags, layers, days, cfg: { entrypoint: [], cmd: [], env: {}, ports: [], volumes: [], workdir: '/', kind: 'shell', os: 'debian', ...cfg } });

export const REGISTRY = [
  image('hello-world', ['latest'], chain([['COPY hello / # buildkit', 13300, { '/hello': '(a small program)' }]]), { cmd: ['/hello'], kind: 'hello', os: 'none' }, 580),
  image('alpine', ['3.20', 'latest'], ALPINE, { cmd: ['/bin/sh'], os: 'alpine' }, 90),
  image('busybox', ['latest'], chain([['ADD busybox.tar.xz / # buildkit', 4.26 * MB, { ...ROOT }]]), { cmd: ['sh'], os: 'alpine' }, 430),
  image('ubuntu', ['24.04', 'latest'], chain([['ADD ubuntu-noble-oci-amd64-root.tar.gz /', 78.1 * MB, { ...ROOT, '/etc/os-release': 'PRETTY_NAME="Ubuntu 24.04 LTS"\nID=ubuntu\n' }]]), { cmd: ['/bin/bash'] }, 35),
  image('debian', ['bookworm-slim'], DEBIAN, { cmd: ['bash'] }, 21),
  image('nginx', ['1.27', 'latest'], on(DEBIAN, [
    ['RUN apt-get install -y nginx=1.27.2 curl ca-certificates # buildkit', 113 * MB, NGINX_FILES], ['COPY docker-entrypoint.sh / # buildkit', 629], ['COPY 10-listen-on-ipv6-by-default.sh /docker-entrypoint.d # buildkit', 955],
    ['COPY 15-local-resolvers.envsh /docker-entrypoint.d # buildkit', 389], ['COPY 20-envsubst-on-templates.sh /docker-entrypoint.d # buildkit', 1210], ['COPY 30-tune-worker-processes.sh /docker-entrypoint.d # buildkit', 4620],
  ]), { entrypoint: ['/docker-entrypoint.sh'], cmd: ['nginx', '-g', 'daemon off;'], ports: [80], kind: 'nginx', env: { NGINX_VERSION: '1.27.2' } }, 16),
  image('nginx', ['alpine'], on(ALPINE, [['RUN apk add --no-cache nginx=1.27.2 curl # buildkit', 35.1 * MB, NGINX_FILES], ['COPY docker-entrypoint.sh / # buildkit', 629], ['COPY 30-tune-worker-processes.sh /docker-entrypoint.d # buildkit', 4620]]),
    { entrypoint: ['/docker-entrypoint.sh'], cmd: ['nginx', '-g', 'daemon off;'], ports: [80], kind: 'nginx', os: 'alpine', env: { NGINX_VERSION: '1.27.2' } }, 16),
  image('redis', ['7.4', '7', 'latest'], on(DEBIAN, [
    ['RUN groupadd -r -g 999 redis && useradd -r -g redis -u 999 redis # buildkit', 4300], ['RUN apt-get install -y gosu tzdata # buildkit', 8.6 * MB], ['RUN make -C /usr/src/redis install # redis 7.4.1 # buildkit', 33.5 * MB],
    ['RUN mkdir /data && chown redis:redis /data # buildkit', 0, dirs('/data')], ['COPY docker-entrypoint.sh /usr/local/bin/ # buildkit', 661],
  ]), { entrypoint: ['docker-entrypoint.sh'], cmd: ['redis-server'], ports: [6379], volumes: ['/data'], workdir: '/data', kind: 'redis', env: { REDIS_VERSION: '7.4.1' } }, 12),
  image('redis', ['alpine'], on(ALPINE, [['RUN addgroup -S redis && adduser -S -G redis redis # buildkit', 4700], ['RUN make -C /usr/src/redis install # redis 7.4.1 # buildkit', 33.1 * MB], ['RUN mkdir /data && chown redis:redis /data # buildkit', 0, dirs('/data')], ['COPY docker-entrypoint.sh /usr/local/bin/ # buildkit', 661]]),
    { entrypoint: ['docker-entrypoint.sh'], cmd: ['redis-server'], ports: [6379], volumes: ['/data'], workdir: '/data', kind: 'redis', os: 'alpine', env: { REDIS_VERSION: '7.4.1' } }, 12),
  image('postgres', ['16', 'latest'], on(DEBIAN, [
    ['RUN groupadd -r postgres --gid=999 && useradd -r -g postgres --uid=999 postgres # buildkit', 4500], ['RUN apt-get install -y gnupg less locales # buildkit', 23.1 * MB], ['RUN apt-get install -y postgresql-16=16.4-1.pgdg120+2 # buildkit', 333 * MB],
    ['RUN mkdir -p /var/lib/postgresql/data # buildkit', 0, dirs('/var/lib/postgresql/data')], ['COPY docker-entrypoint.sh /usr/local/bin/ # buildkit', 15100],
  ]), { entrypoint: ['docker-entrypoint.sh'], cmd: ['postgres'], ports: [5432], volumes: ['/var/lib/postgresql/data'], kind: 'postgres', env: { PG_MAJOR: '16', PGDATA: '/var/lib/postgresql/data' } }, 19),
  image('python', ['3.12-slim'], on(DEBIAN, [['RUN apt-get install -y ca-certificates netbase tzdata # buildkit', 9.2 * MB], ['RUN build and install Python 3.12.7 with pip # buildkit', 40.1 * MB, dirs('/usr/local/lib/python3.12/site-packages')], ['RUN ln -s idle3 idle && ln -s pip3 pip && ln -s python3 python # buildkit', 0]]),
    { cmd: ['python3'], kind: 'python', env: { PYTHON_VERSION: '3.12.7' } }, 25),
  image('node', ['20-alpine'], on(ALPINE, [['RUN addgroup -g 1000 node && install Node.js 20.18.0 # buildkit', 124 * MB], ['RUN install yarn 1.22.22 # buildkit', 5.3 * MB], ['COPY docker-entrypoint.sh /usr/local/bin/ # buildkit', 388]]),
    { entrypoint: ['docker-entrypoint.sh'], cmd: ['node'], kind: 'node', os: 'alpine', env: { NODE_VERSION: '20.18.0' } }, 30),
];

/** representative installed sizes (bytes) for the build steps that fetch packages */
export const PIP = { flask: 11.9 * MB, redis: 2.9 * MB, requests: 1.6 * MB, gunicorn: 1.3 * MB, numpy: 68 * MB, pandas: 190 * MB, django: 45 * MB, fastapi: 9.4 * MB, uvicorn: 1.9 * MB, pytest: 6.1 * MB };

export const PROJECT = {
  'Dockerfile': `# The recipe for the guestbook image
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8000
CMD ["python", "app.py"]
`,
  'app.py': `# A tiny guestbook. It counts its visitors in Redis.
import os
import redis
from flask import Flask

GREETING = "Welcome to the museum guestbook!"
PORT = 8000

app = Flask(__name__)
db = redis.Redis(host=os.environ.get("REDIS_HOST", "redis"), port=6379)

@app.route("/")
def index():
    count = db.incr("visitors")
    return f"{GREETING} You are visitor number {count}.\\n"

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=PORT)
`,
  'requirements.txt': 'flask==3.0.3\nredis==5.0.8\n',
  'compose.yaml': `# Two services that belong together
services:
  web:
    build: .
    ports:
      - "8000:8000"
    environment:
      REDIS_HOST: redis
    depends_on:
      - redis
  redis:
    image: redis:7
    volumes:
      - visits:/data

volumes:
  visits:
`,
  'site/index.html': '<h1>Namaste from the museum</h1>\n<p>This page lives in a folder on your computer, outside every container.</p>\n',
};

export const HELLO = `
Hello from Docker!
This message shows that the simulated installation is working.

To produce it, Docker took these steps:
 1. The docker client asked the Docker daemon to run the image "hello-world".
 2. The daemon did not have that image, so it pulled it from the registry.
 3. The daemon created a container from the image and started its program.
 4. The program printed this text, the daemon passed it to your terminal,
    and the container stopped because its program had finished.
`;
export const NAMES = ['eager_bose', 'brave_raman', 'keen_ramanujan', 'jolly_curie', 'bold_lovelace', 'wise_turing', 'calm_hopper', 'happy_kalam', 'quiet_noether', 'vivid_sarabhai', 'kind_feynman', 'witty_franklin', 'merry_bhabha', 'sharp_meitner'];
