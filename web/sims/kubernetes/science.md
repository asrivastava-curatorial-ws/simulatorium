## What Kubernetes is

Kubernetes runs programs, packed as container images, on a group of machines called a **cluster**. Its central idea is the **control loop**: you store a description of what you want, and independent controllers keep comparing that description with what exists and act on the difference, for ever.

- A **pod** is one running copy of a program (one or more containers sharing an address).
- A **Deployment** says "keep N pods of this template running". It works through **ReplicaSets**, one per version of the template.
- The **scheduler** picks a machine (a **node**) for every new pod; the **kubelet** on that node starts it.
- A **Service** is one lasting address in front of a changing set of pods, chosen by their labels.
- A **HorizontalPodAutoscaler** changes the N of a Deployment according to measured load.

## What this simulator does faithfully

**Deployment and ReplicaSet controllers.** A changed pod template creates a new ReplicaSet named after a hash of the template. A rolling update follows the real rules: with the defaults *maxSurge 25 %* (rounded up) and *maxUnavailable 25 %* (rounded down), the new set grows while the total stays at most desired + surge, and old pods are removed only while at least desired − unavailable pods are ready. Old pods that are not ready are removed first. New pods that never become ready stop the roll-out and leave the old ones serving. `rollout undo` returns to the previous template and gives its ReplicaSet a new revision number.

**Scheduler.** A pod fits a node if the node is Ready, not cordoned, not tainted against it (the control-plane node is), and the *requests* of the pods already there leave room for its own. Among nodes that fit, the one with more free capacity and fewer pods of the same set is preferred. A pod that fits nowhere stays Pending with the real message (`0/4 nodes are available: …`).

**Kubelet.** Pulling an image (once per node), ContainerCreating, Running, Ready; `ErrImagePull` and `ImagePullBackOff` for an image that does not exist; `CrashLoopBackOff` for a program that exits, with the real back-off of 10, 20, 40 … seconds up to 5 minutes.

**Node failure.** A node that stops reporting is marked NotReady after the *node monitor grace period* (50 seconds in current releases, 40 in older ones). Its pods are taken out of Services at once. They are deleted only when their default *toleration* of an unreachable node has run out, after 300 seconds, and only then does the ReplicaSet create replacements. The deleted pods stay *Terminating* until the machine answers again.

**Services.** A Service has a cluster address; a NodePort Service also opens one port (30000 to 32767) on every node. Requests go only to pods that are Ready. Inside the cluster the Service is found by name (`web`, `web.default.svc.cluster.local`).

**Autoscaler.** Every 15 seconds: desired = ceil(current × measured ÷ target), where measured is the average processor use as a percentage of the pods' *request*; no change within 10 % of the target; at most double (or +4) per step upward; downward only to the highest recommendation of the last 5 minutes. Without a processor request it reports `<unknown>`.

**kubectl.** Tables, names, ages, error messages and the words of `describe` follow kubectl 1.31.

## What is simplified

- One namespace of yours (`default`); the system pods in `kube-system` are only listed. No ConfigMaps, Secrets, volumes, Ingress, Jobs, StatefulSets, DaemonSets, probes, affinity rules, priorities, quotas or network policies.
- One container per pod. A pod is Ready 0.7 s after its container starts, because there are no readiness probes.
- The programs are models. A web pod uses processor time in proportion to the requests it receives (a fixed cost per request) up to its limit; beyond that, requests are turned away. Real overload shows as slow answers first.
- Requests are dealt to ready pods in turn. Real clusters choose at random per connection.
- Image names are limited to a small list; pulling takes 2.6 s; a pod ends 1.4 s after it is deleted (the real grace period is up to 30 s).
- Metrics are available at once and change smoothly; a real metrics server samples every 15 seconds or so.
- `kubectl apply` replaces the fields found in the file; the real three-way merge with the previous configuration is not modelled.
- Commands that wait in real life (`rollout status`, `get -w`, `logs -f`, `drain`) return at once.

## Sources

- Kubernetes documentation, kubernetes.io/docs: "Deployments" (rolling update rules), "ReplicaSet", "Kubernetes Scheduler", "Pod Lifecycle" (back-off), "Node Status" and "Nodes" (grace period, heartbeats), "Taints and Tolerations" (the 300-second default), "Service", "Horizontal Pod Autoscaling" (the algorithm and its defaults), "kubectl reference".
- The Kubernetes source code, github.com/kubernetes/kubernetes: `pkg/controller/deployment/rolling.go` and `util/deployment_util.go`, `pkg/controller/replicaset`, `pkg/controller/podautoscaler`, `staging/src/k8s.io/apimachinery/pkg/util/duration` (how ages are printed).
- B. Burns, B. Grant, D. Oppenheimer, E. Brewer, J. Wilkes, "Borg, Omega, and Kubernetes", *ACM Queue* 14 (1), 2016.
- A. Verma et al., "Large-scale cluster management at Google with Borg", EuroSys 2015.
