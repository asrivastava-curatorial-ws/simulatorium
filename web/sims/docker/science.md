## What Docker is

A **container** is an ordinary program running on the host's own Linux kernel, but fenced in: it sees its own files, its own process list, its own network address and its own host name. Nothing is emulated, which is why containers start in a fraction of a second and why a container can only run programs built for the host's kind of kernel.

An **image** is the packed file system a container starts from, together with a note of what to run. Images are built in steps, and every step that changes files adds a **layer**. Layers are read-only and are identified by their contents and everything beneath them, so two images that begin the same way share those layers on disk and on the wire.

A container adds one thin writable layer on top of its image (copy-on-write). Everything it changes lives there and disappears when the container is removed. Data that must last goes into a **volume**, or into a folder of the host mounted into the container.

## What this simulator does faithfully

- **Images and layers.** Pulling fetches only layers that are not yet present (*Already exists*); `docker history` lists them; removing an image deletes only layers no other image needs; `docker system df` counts each layer once.
- **Building.** A Dockerfile is read step by step. `FROM`, `RUN`, `COPY`, `ADD` and `WORKDIR` make layers; `ENV`, `EXPOSE`, `CMD`, `ENTRYPOINT`, `VOLUME` only change the image's settings. A step is taken from the **build cache** when its parent layer and its instruction are unchanged, and for `COPY` when the copied files are unchanged too; once one step is rebuilt, all later steps are. Several `FROM` stages and `COPY --from` work. Files deleted in a later step still cost their space in the earlier layer.
- **Containers.** Their life cycle (created, running, exited with a status), names, logs, `exec`, `--rm`, the copy-on-write layer, and what `docker stop` does: a polite signal first, a kill after the grace period. Programs that ignore the polite signal end with status 137, as in real life.
- **Ports.** A container's port is reachable from the host only when published with `-p`; two containers cannot publish the same host port.
- **Networks.** Containers on the same network reach each other by address. On networks you create they also find each other **by name**; on the default bridge they do not. A stopped container has no address.
- **Volumes.** Named volumes outlive containers; a new empty volume mounted over a folder of the image starts with that folder's files; images that declare a `VOLUME` get an unnamed one each time; bind mounts show a host folder inside the container.
- **Compose.** Services, build, image, ports, environment, volumes, depends_on and command are read from `compose.yaml`; the project gets its own network where service names resolve.

## What is simplified

- The programs inside containers are small models: nginx serves files, Redis keeps keys (SET, GET, INCR, DEL, KEYS, SAVE), PostgreSQL only starts and stops, and the sample Python application is *understood*, not executed: its greeting text and port are read from `app.py`. Other Python or Node programs only print their `print("…")` lines.
- The shell inside a container knows a few dozen commands and no pipes. `curl`, `wget` and `ping` exist in every simulated container; real minimal images often leave them out.
- Image names, layer lists and sizes are **representative** of the official images at the time of writing, not a copy of the registry. Sizes of installed packages are typical values. Build times are invented.
- Identifiers are short fingerprints, not real SHA-256 digests. There is no image compression, no multi-platform manifest, no security options, no resource limits, no health checks, no swarm.
- Only bridge networks (and `host`, `none`) exist, and only TCP. The outside internet is not simulated.
- Commands that would hold the terminal (`docker run` without `-d` for a server, `docker logs -f`, `docker compose up` without `-d`) return at once and say so.
- A foreground command never waits: the ten-second grace period of `docker stop` passes instantly.

## Sources

- Docker documentation, docs.docker.com: "Storage drivers" and "OverlayFS storage driver" (layers and copy-on-write), "Networking overview" and "Bridge network driver" (name resolution on user-defined networks), "Volumes", "Dockerfile reference", "Build cache", "Compose file reference".
- Open Container Initiative, *Image Format Specification* and *Runtime Specification*, opencontainers.org.
- M. Kerrisk, "Namespaces in operation", LWN.net, 2013 to 2016, and the Linux manual pages namespaces(7) and cgroups(7): how the kernel isolates a container.
- D. Merkel, "Docker: lightweight Linux containers for consistent development and deployment", *Linux Journal* 239, 2014.
