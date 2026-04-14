# Service Mesh MCP Server

> **Community project** — not affiliated with, endorsed by, or supported by Red Hat, Inc., the Istio project, or the Cloud Native Computing Foundation (CNCF). All product names, trademarks, and registered trademarks are the property of their respective owners.

A [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server that enables AI agents to manage **Red Hat OpenShift Service Mesh** and **Istio** resources through the Kubernetes API. Manage VirtualServices, DestinationRules, Gateways, AuthorizationPolicies, PeerAuthentication, Telemetry, and more — all from your AI-powered IDE.

---

## Table of Contents

- [Overview](#overview)
- [Compatibility](#compatibility)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Tools](#tools)
  - [Networking — Traffic Management](#networking--traffic-management)
  - [Security — Authentication & Authorization](#security--authentication--authorization)
  - [Telemetry & Observability](#telemetry--observability)
  - [Istio Control Plane (Sail Operator)](#istio-control-plane-sail-operator)
  - [Mesh Diagnostics](#mesh-diagnostics)
  - [Kubernetes Gateway API](#kubernetes-gateway-api)
  - [Documentation Fetcher](#documentation-fetcher)
- [Resources (Auto-feeding)](#resources-auto-feeding)
- [Usage Examples](#usage-examples)
- [Security](#security)
- [Official References](#official-references)
- [License](#license)

---

## Overview

This MCP server exposes **46+ tools** organized across the full Istio API surface:

| Domain | Capabilities |
|--------|-------------|
| **Traffic Management** | VirtualService, DestinationRule, Gateway, ServiceEntry, Sidecar, EnvoyFilter, WorkloadEntry, WorkloadGroup |
| **Security** | PeerAuthentication (mTLS), AuthorizationPolicy (RBAC), RequestAuthentication (JWT) |
| **Telemetry** | Telemetry resources, WasmPlugin |
| **Control Plane** | Istio CR (Sail Operator), IstioRevision, IstioCNI |
| **Diagnostics** | Mesh config, pod health, sidecar injection check, full resource summary |
| **Gateway API** | Kubernetes Gateway, HTTPRoute (Istio as Gateway API implementation) |
| **Documentation** | Fetch official docs from trusted sources at runtime |

The server also exposes **3 MCP Resources** that auto-feed AI agents with official Red Hat and upstream community documentation, API references, and GitHub repository links.

---

## Compatibility

| Product | Versions |
|---------|----------|
| **Red Hat OpenShift Service Mesh** | 3.0, 3.1, 3.2, 3.3 (Sail Operator) |
| **Red Hat OpenShift Service Mesh (legacy)** | 2.x (Maistra) |
| **Istio (upstream)** | 1.20+ (networking/security/telemetry v1 APIs) |
| **Envoy Proxy** | Included as data plane via Istio |
| **Kiali** | Included in OSSM — observability console |
| **Kubernetes** | 1.25+ with Istio CRDs installed |
| **OpenShift** | 4.14+ |

---

## Prerequisites

- **Node.js** >= 18
- **Kubernetes cluster** with Istio or OpenShift Service Mesh installed
- **Bearer token** with permissions to read/write Istio CRDs
- **API server URL** of the target cluster

---

## Installation

```bash
git clone https://github.com/ffelicissimo/servicemesh-mcp-server.git
cd servicemesh-mcp-server
npm install
npm run build
```

### Cursor IDE Configuration

Add to your `~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (project):

```json
{
  "mcpServers": {
    "servicemesh": {
      "command": "node",
      "args": ["/path/to/servicemesh-mcp-server/dist/index.js"],
      "env": {
        "KUBE_API_SERVER": "https://api.your-cluster.example.com:6443",
        "KUBE_TOKEN": "your-service-account-token",
        "KUBE_NAMESPACE": "istio-system"
      }
    }
  }
}
```

### VS Code / Continue Configuration

```json
{
  "mcpServers": {
    "servicemesh": {
      "command": "node",
      "args": ["/path/to/servicemesh-mcp-server/dist/index.js"],
      "env": {
        "KUBE_API_SERVER": "https://api.your-cluster.example.com:6443",
        "KUBE_TOKEN": "your-service-account-token",
        "KUBE_NAMESPACE": "istio-system"
      }
    }
  }
}
```

---

## Configuration

| Environment Variable | Required | Default | Description |
|---------------------|----------|---------|-------------|
| `KUBE_API_SERVER` | **Yes** | — | Kubernetes API server URL (e.g. `https://api.example.com:6443`) |
| `KUBE_TOKEN` | **Yes** | — | Bearer token for Kubernetes API authentication |
| `KUBE_NAMESPACE` | No | `istio-system` | Default namespace for Istio resource operations |
| `KUBE_CONTEXT` | No | — | Kubernetes context name (informational) |
| `KUBE_CA_CERT` | No | — | Custom CA certificate for API server TLS verification |

### Obtaining a Token

```bash
# OpenShift — use a service account token
oc create sa mesh-admin -n istio-system
oc adm policy add-cluster-role-to-user cluster-admin -z mesh-admin -n istio-system
oc create token mesh-admin -n istio-system --duration=87600h

# Kubernetes — create a service account with RBAC
kubectl create sa mesh-admin -n istio-system
kubectl create clusterrolebinding mesh-admin-binding \
  --clusterrole=cluster-admin --serviceaccount=istio-system:mesh-admin
kubectl create token mesh-admin -n istio-system
```

---

## Tools

### Networking — Traffic Management

| Tool | Description |
|------|-------------|
| `list_virtualservices` | List all VirtualService resources in a namespace |
| `get_virtualservice` | Get a specific VirtualService — routes, match conditions, retries, timeouts, fault injection |
| `create_virtualservice` | Create a VirtualService with HTTP/TCP/TLS routing rules, traffic splitting, mirroring, CORS |
| `update_virtualservice` | Update (replace) a VirtualService — canary deployments, blue-green routing changes |
| `delete_virtualservice` | Delete a VirtualService |
| `list_destinationrules` | List all DestinationRule resources — load balancing, connection pools, outlier detection |
| `get_destinationrule` | Get a specific DestinationRule with traffic policies and subsets |
| `create_destinationrule` | Create a DestinationRule — load balancing mode, circuit breaker, TLS settings, subsets |
| `delete_destinationrule` | Delete a DestinationRule |
| `list_gateways` | List all Istio Gateway resources — mesh edge ingress/egress configuration |
| `get_gateway` | Get a specific Gateway — ports, protocols, TLS termination settings |
| `create_gateway` | Create an Istio Gateway with server definitions and TLS configuration |
| `delete_gateway` | Delete an Istio Gateway |
| `list_serviceentries` | List all ServiceEntry resources — external service registration |
| `get_serviceentry` | Get a specific ServiceEntry — hosts, ports, resolution, endpoints |
| `create_serviceentry` | Create a ServiceEntry for external APIs, databases, or mesh-internal services |
| `delete_serviceentry` | Delete a ServiceEntry |
| `list_sidecars` | List all Sidecar resources — proxy scope configuration |
| `get_sidecar` | Get a specific Sidecar — ingress/egress listeners, imported services |
| `list_envoyfilters` | List all EnvoyFilter resources — custom Envoy proxy patches |
| `get_envoyfilter` | Get a specific EnvoyFilter — workload selector, config patches |
| `list_workloadentries` | List WorkloadEntry resources — non-Kubernetes workloads in the mesh |
| `list_workloadgroups` | List WorkloadGroup resources — workload templates |

### Security — Authentication & Authorization

| Tool | Description |
|------|-------------|
| `list_peerauthentications` | List PeerAuthentication resources — mTLS policies |
| `get_peerauthentication` | Get a specific PeerAuthentication — mTLS mode (STRICT/PERMISSIVE/DISABLE) |
| `create_peerauthentication` | Create mTLS policy — mesh-wide, namespace-wide, or workload-specific |
| `delete_peerauthentication` | Delete a PeerAuthentication policy |
| `list_authorizationpolicies` | List AuthorizationPolicy resources — RBAC access control |
| `get_authorizationpolicy` | Get a specific AuthorizationPolicy — action, rules, conditions |
| `create_authorizationpolicy` | Create access control — ALLOW/DENY/CUSTOM/AUDIT with source/destination matching |
| `delete_authorizationpolicy` | Delete an AuthorizationPolicy |
| `list_requestauthentications` | List RequestAuthentication resources — JWT validation |
| `get_requestauthentication` | Get a specific RequestAuthentication — JWT rules, issuer, JWKS |
| `create_requestauthentication` | Create JWT authentication — issuer, jwksUri, audiences, claim-to-header mapping |

### Telemetry & Observability

| Tool | Description |
|------|-------------|
| `list_telemetry` | List Telemetry resources — metrics, tracing, access logging config |
| `get_telemetry` | Get a specific Telemetry resource — provider settings, sampling rates |
| `create_telemetry` | Create Telemetry config — tracing provider, sampling %, custom tags, access logging |
| `list_wasmplugins` | List WasmPlugin resources — custom WebAssembly extensions for Envoy |

### Istio Control Plane (Sail Operator)

| Tool | Description |
|------|-------------|
| `list_istio_controlplanes` | List Istio CR resources (Sail Operator) — control plane lifecycle management |
| `list_istiorevisions` | List IstioRevision resources — canary upgrades, revision-based selection |
| `list_istiocni` | List IstioCNI resources — CNI plugin configuration for pod network setup |

### Mesh Diagnostics

| Tool | Description |
|------|-------------|
| `get_mesh_config` | Retrieve MeshConfig from istio ConfigMap — global mesh settings |
| `list_istio_pods` | List Istio control plane pods — istiod, gateways, CNI health check |
| `check_sidecar_injection` | Check sidecar injection status per namespace — labels, pod counts |
| `list_all_istio_resources` | Summary of all Istio resources in a namespace — quick topology overview |

### Kubernetes Gateway API

| Tool | Description |
|------|-------------|
| `list_k8s_gateways` | List Kubernetes Gateway API Gateway resources (Istio implementation) |
| `list_httproutes` | List HTTPRoute resources — K8s Gateway API HTTP routing (replaces VirtualService) |

### Documentation Fetcher

| Tool | Description |
|------|-------------|
| `fetch_official_docs` | Fetch content from trusted official documentation domains (Red Hat, Istio, Envoy, Kiali, OpenTelemetry, GitHub) |

---

## Resources (Auto-feeding)

The server exposes three MCP Resources that AI agents can query for up-to-date documentation:

| Resource URI | Content |
|-------------|---------|
| `docs://servicemesh/redhat` | Official Red Hat OpenShift Service Mesh documentation (OSSM 3.x, 2.x), product pages, plus all Red Hat GitHub repos (Sail Operator, Istio/Proxy forks, Federation, Maistra legacy) |
| `docs://servicemesh/upstream` | Upstream Istio, Envoy, Kiali, Jaeger, OpenTelemetry documentation. Concepts, API reference, task guides, plus all community GitHub repos (istio/istio, envoyproxy/envoy, kiali/kiali, jaeger, OTel Collector, Sail Operator) |
| `docs://servicemesh/api-reference` | Complete Istio CRD reference: networking (VirtualService, DestinationRule, Gateway, ServiceEntry, Sidecar, EnvoyFilter), security (PeerAuthentication, AuthorizationPolicy, RequestAuthentication), telemetry, extensions (WasmPlugin), and Kubernetes Gateway API (Gateway, HTTPRoute, GRPCRoute, TCPRoute) |

---

## Usage Examples

### List all VirtualServices

> "List all VirtualServices in the bookinfo namespace"

The agent will call `list_virtualservices` with `namespace: "bookinfo"`.

### Create a canary deployment

> "Create a VirtualService that sends 90% of traffic to reviews v1 and 10% to reviews v2"

The agent will call `create_virtualservice` with an appropriate traffic-splitting spec.

### Enable strict mTLS

> "Enable strict mTLS for the entire production namespace"

The agent will call `create_peerauthentication` with `mtls.mode: STRICT`.

### Check mesh health

> "What's the status of sidecar injection in the my-app namespace?"

The agent will call `check_sidecar_injection` with the target namespace.

### Create an authorization policy

> "Deny all traffic to the payments service except from the checkout service"

The agent will call `create_authorizationpolicy` with appropriate source/destination rules.

### Get a mesh topology overview

> "Show me all Istio resources in the default namespace"

The agent will call `list_all_istio_resources` for a complete summary.

---

## Security

- **Zero sensitive data** in the codebase: no hostnames, passwords, tokens, secrets, domains, or client information.
- Credentials are provided **exclusively** via environment variables at runtime.
- All examples use **generic placeholders** (`example.com`, `your-token`).
- The `fetch_official_docs` tool validates URLs against a **trusted domain allowlist**: `docs.redhat.com`, `access.redhat.com`, `istio.io`, `envoyproxy.io`, `kiali.io`, `opentelemetry.io`, `github.com`.
- Apache 2.0 license — open source, community-driven.

---

## Official References

### Red Hat OpenShift Service Mesh

| Resource | URL |
|----------|-----|
| Product Documentation (latest) | https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/latest |
| OSSM 3.3 — Installing | https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html-single/installing/index |
| OSSM 3.3 — About | https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html/about/ossm-understanding-service-mesh |
| OSSM 3.3 — Gateways | https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html/gateways/index |
| OSSM 3.3 — Release Notes | https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html/release_notes/index |
| OCP 4.19 — Service Mesh | https://docs.redhat.com/en/documentation/openshift_container_platform/4.19/html-single/service_mesh/ |
| Red Hat Product Page | https://www.redhat.com/en/technologies/cloud-computing/openshift/service-mesh |

### Red Hat GitHub Repositories

| Repository | Description |
|-----------|-------------|
| [openshift-service-mesh](https://github.com/openshift-service-mesh) | Official Red Hat OSSM organization |
| [sail-operator (Red Hat fork)](https://github.com/openshift-service-mesh/sail-operator) | Sail Operator for OpenShift |
| [istio (Red Hat fork)](https://github.com/openshift-service-mesh/istio) | Red Hat downstream Istio fork |
| [proxy (Red Hat fork)](https://github.com/openshift-service-mesh/proxy) | Red Hat downstream Envoy proxy fork |
| [federation](https://github.com/openshift-service-mesh/federation) | Mesh federation across clusters |
| [maistra/istio (legacy)](https://github.com/maistra/istio) | OSSM 2.x Maistra Istio fork |
| [maistra/istio-operator (legacy)](https://github.com/maistra/istio-operator) | OSSM 2.x operator |

### Istio (Upstream)

| Resource | URL |
|----------|-----|
| Istio Documentation | https://istio.io/latest/docs/ |
| Networking API Reference | https://istio.io/latest/docs/reference/config/networking/ |
| Security API Reference | https://istio.io/latest/docs/reference/config/security/ |
| Telemetry API Reference | https://istio.io/latest/docs/reference/config/telemetry/ |
| istioctl Reference | https://istio.io/latest/docs/reference/commands/istioctl/ |

### Upstream GitHub Repositories

| Repository | Description |
|-----------|-------------|
| [istio/istio](https://github.com/istio/istio) | Core Istio platform — 38k+ stars |
| [istio/api](https://github.com/istio/api) | Istio API definitions (protobuf) |
| [istio/proxy](https://github.com/istio/proxy) | Istio sidecar proxy (Envoy-based) |
| [istio/ztunnel](https://github.com/istio/ztunnel) | Zero-trust tunnel for ambient mesh |
| [istio-ecosystem/sail-operator](https://github.com/istio-ecosystem/sail-operator) | Upstream Sail Operator |
| [envoyproxy/envoy](https://github.com/envoyproxy/envoy) | Envoy proxy — 27k+ stars, CNCF graduated |
| [kiali/kiali](https://github.com/kiali/kiali) | Kiali observability console — 3.6k stars |
| [jaegertracing/jaeger](https://github.com/jaegertracing/jaeger) | Jaeger distributed tracing — 21k+ stars |
| [open-telemetry/opentelemetry-collector](https://github.com/open-telemetry/opentelemetry-collector) | OTel Collector |

---

## License

Apache License 2.0 — see [LICENSE](./LICENSE).
