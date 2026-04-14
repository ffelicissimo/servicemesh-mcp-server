#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Configuration from environment
// ---------------------------------------------------------------------------
const KUBECONFIG_CONTEXT = process.env.KUBE_CONTEXT || "";
const KUBE_API_SERVER = process.env.KUBE_API_SERVER || "";
const KUBE_TOKEN = process.env.KUBE_TOKEN || "";
const KUBE_NAMESPACE = process.env.KUBE_NAMESPACE || "istio-system";
const KUBE_CA_CERT = process.env.KUBE_CA_CERT || "";

// ---------------------------------------------------------------------------
// Kubernetes API helper
// ---------------------------------------------------------------------------
async function kubeRequest(
  method: string,
  path: string,
  body?: unknown
): Promise<any> {
  if (!KUBE_API_SERVER) {
    throw new Error(
      "KUBE_API_SERVER environment variable is required. Set it to the Kubernetes API server URL (e.g. https://api.example.com:6443)."
    );
  }
  if (!KUBE_TOKEN) {
    throw new Error(
      "KUBE_TOKEN environment variable is required. Set it to a valid Kubernetes bearer token."
    );
  }

  const url = `${KUBE_API_SERVER.replace(/\/$/, "")}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${KUBE_TOKEN}`,
    Accept: "application/json",
  };
  if (body) {
    headers["Content-Type"] = "application/json";
  }

  const fetchOpts: RequestInit = {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  };

  if (KUBE_CA_CERT) {
    (fetchOpts as any).dispatcher = undefined;
  }

  const resp = await fetch(url, fetchOpts);
  const text = await resp.text();

  if (!resp.ok) {
    throw new Error(`Kubernetes API ${method} ${path} failed (${resp.status}): ${text}`);
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------------------
// Istio API groups and versions
// ---------------------------------------------------------------------------
const ISTIO_NETWORKING_API = "networking.istio.io/v1";
const ISTIO_SECURITY_API = "security.istio.io/v1";
const ISTIO_TELEMETRY_API = "telemetry.istio.io/v1";

function networkingPath(resource: string, namespace: string, name?: string): string {
  const base = `/apis/networking.istio.io/v1/namespaces/${namespace}/${resource}`;
  return name ? `${base}/${name}` : base;
}

function securityPath(resource: string, namespace: string, name?: string): string {
  const base = `/apis/security.istio.io/v1/namespaces/${namespace}/${resource}`;
  return name ? `${base}/${name}` : base;
}

function telemetryPath(resource: string, namespace: string, name?: string): string {
  const base = `/apis/telemetry.istio.io/v1/namespaces/${namespace}/${resource}`;
  return name ? `${base}/${name}` : base;
}

function clusterSecurityPath(resource: string, name?: string): string {
  const base = `/apis/security.istio.io/v1/${resource}`;
  return name ? `${base}/${name}` : base;
}

// ---------------------------------------------------------------------------
// MCP Server initialization
// ---------------------------------------------------------------------------
const server = new McpServer({
  name: "servicemesh-mcp-server",
  version: "1.0.0",
  description:
    "MCP Server for Red Hat OpenShift Service Mesh / Istio. " +
    "Manages Istio CRDs (VirtualService, DestinationRule, Gateway, ServiceEntry, " +
    "AuthorizationPolicy, PeerAuthentication, Sidecar, EnvoyFilter, Telemetry, WasmPlugin) " +
    "and provides observability queries via the Kubernetes API.",
});

// ============================================================================
// TOOLS — Networking
// ============================================================================

// --- VirtualService ---------------------------------------------------------
server.tool(
  "list_virtualservices",
  "List all Istio VirtualService resources in a namespace. VirtualServices define routing rules that control how requests are routed to services within the mesh.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("virtualservices", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_virtualservice",
  "Get a specific VirtualService by name. Returns the full spec including hosts, gateways, HTTP/TCP/TLS routes, match conditions, retries, timeouts, and fault injection config.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("VirtualService name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", networkingPath("virtualservices", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_virtualservice",
  "Create a new VirtualService. Provide the full Istio VirtualService spec including hosts, gateways, and routing rules (HTTP routes with match conditions, route destinations, retries, timeouts, fault injection, header manipulation, traffic mirroring, CORS policy).",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("VirtualService name"),
    spec: z.record(z.any()).describe("VirtualService spec object (hosts, gateways, http, tcp, tls)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_NETWORKING_API,
      kind: "VirtualService",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", networkingPath("virtualservices", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "update_virtualservice",
  "Update (replace) an existing VirtualService. Provide the complete updated spec. Useful for modifying routing rules, adding canary/blue-green traffic splitting, changing timeouts, or adding fault injection.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("VirtualService name"),
    spec: z.record(z.any()).describe("Updated VirtualService spec object"),
  },
  async ({ namespace, name, spec }) => {
    const existing = await kubeRequest("GET", networkingPath("virtualservices", namespace, name));
    existing.spec = spec;
    const data = await kubeRequest("PUT", networkingPath("virtualservices", namespace, name), existing);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_virtualservice",
  "Delete a VirtualService by name. This removes all routing rules defined by this VirtualService.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("VirtualService name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("DELETE", networkingPath("virtualservices", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- DestinationRule --------------------------------------------------------
server.tool(
  "list_destinationrules",
  "List all Istio DestinationRule resources in a namespace. DestinationRules define policies applied to traffic after routing (load balancing, connection pool, outlier detection, TLS settings).",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("destinationrules", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_destinationrule",
  "Get a specific DestinationRule by name. Returns traffic policy (load balancer settings, connection pool, outlier detection, TLS mode) and subset definitions.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("DestinationRule name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", networkingPath("destinationrules", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_destinationrule",
  "Create a new DestinationRule. Configure traffic policies: load balancing (ROUND_ROBIN, LEAST_REQUEST, RANDOM, PASSTHROUGH), connection pool limits, outlier detection (consecutive errors, ejection time), TLS mode (DISABLE, SIMPLE, MUTUAL, ISTIO_MUTUAL), and subsets for version-based routing.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("DestinationRule name"),
    spec: z.record(z.any()).describe("DestinationRule spec (host, trafficPolicy, subsets)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_NETWORKING_API,
      kind: "DestinationRule",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", networkingPath("destinationrules", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_destinationrule",
  "Delete a DestinationRule by name.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("DestinationRule name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("DELETE", networkingPath("destinationrules", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- Gateway ----------------------------------------------------------------
server.tool(
  "list_gateways",
  "List all Istio Gateway resources in a namespace. Gateways describe load balancers at the edge of the mesh receiving incoming or outgoing HTTP/TCP connections. They configure exposed ports, protocols, and TLS settings.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("gateways", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_gateway",
  "Get a specific Istio Gateway by name. Returns servers (port, hosts, TLS settings) and selector configuration.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("Gateway name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", networkingPath("gateways", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_gateway",
  "Create a new Istio Gateway. Define servers with port (number, name, protocol), hosts, and TLS configuration (mode: PASSTHROUGH, SIMPLE, MUTUAL, AUTO_PASSTHROUGH, ISTIO_MUTUAL). Use selector to bind to specific ingress gateway workloads.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("Gateway name"),
    spec: z.record(z.any()).describe("Gateway spec (selector, servers)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_NETWORKING_API,
      kind: "Gateway",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", networkingPath("gateways", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_gateway",
  "Delete an Istio Gateway by name.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("Gateway name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("DELETE", networkingPath("gateways", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- ServiceEntry -----------------------------------------------------------
server.tool(
  "list_serviceentries",
  "List all Istio ServiceEntry resources in a namespace. ServiceEntries add entries to Istio's internal service registry, enabling mesh services to access external services or adding internal services not in the platform registry.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("serviceentries", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_serviceentry",
  "Get a specific ServiceEntry by name. Returns hosts, addresses, ports, location (MESH_EXTERNAL/MESH_INTERNAL), resolution (NONE, STATIC, DNS, DNS_ROUND_ROBIN), and endpoints.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("ServiceEntry name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", networkingPath("serviceentries", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_serviceentry",
  "Create a new ServiceEntry. Register external services (APIs, databases) or mesh-internal services. Configure hosts, ports, protocol, location, resolution strategy, and endpoints.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("ServiceEntry name"),
    spec: z.record(z.any()).describe("ServiceEntry spec (hosts, ports, location, resolution, endpoints)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_NETWORKING_API,
      kind: "ServiceEntry",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", networkingPath("serviceentries", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_serviceentry",
  "Delete a ServiceEntry by name.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("ServiceEntry name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("DELETE", networkingPath("serviceentries", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- Sidecar ----------------------------------------------------------------
server.tool(
  "list_sidecars",
  "List all Istio Sidecar resources in a namespace. Sidecar resources configure the scope of the Envoy proxy for workloads — controlling egress listeners, imported/exported services, and ingress listeners.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("sidecars", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_sidecar",
  "Get a specific Sidecar resource by name.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("Sidecar name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", networkingPath("sidecars", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- EnvoyFilter ------------------------------------------------------------
server.tool(
  "list_envoyfilters",
  "List all Istio EnvoyFilter resources in a namespace. EnvoyFilters provide a mechanism to customize the Envoy proxy configuration generated by Istio. Use with caution — incorrect filters can destabilize the mesh.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("envoyfilters", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_envoyfilter",
  "Get a specific EnvoyFilter by name. Returns workloadSelector, configPatches (applyTo, match, patch with operation and value).",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("EnvoyFilter name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", networkingPath("envoyfilters", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- WorkloadEntry ----------------------------------------------------------
server.tool(
  "list_workloadentries",
  "List all Istio WorkloadEntry resources in a namespace. WorkloadEntries represent non-Kubernetes workloads (VMs, bare metal) that should be part of the mesh.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("workloadentries", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- WorkloadGroup ----------------------------------------------------------
server.tool(
  "list_workloadgroups",
  "List all Istio WorkloadGroup resources in a namespace. WorkloadGroups describe a collection of workload instances sharing common properties for bootstrap and template.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", networkingPath("workloadgroups", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ============================================================================
// TOOLS — Security
// ============================================================================

// --- PeerAuthentication -----------------------------------------------------
server.tool(
  "list_peerauthentications",
  "List all Istio PeerAuthentication resources in a namespace. PeerAuthentication defines mutual TLS (mTLS) policy: STRICT (mTLS required), PERMISSIVE (allow both), DISABLE, or UNSET. Can be mesh-wide, namespace-wide, or workload-specific.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", securityPath("peerauthentications", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_peerauthentication",
  "Get a specific PeerAuthentication by name. Returns mtls mode and optional portLevelMtls configuration.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("PeerAuthentication name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", securityPath("peerauthentications", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_peerauthentication",
  "Create a new PeerAuthentication policy. Set mutual TLS mode: STRICT (enforce mTLS for all traffic), PERMISSIVE (accept both mTLS and plaintext), DISABLE (no mTLS), UNSET (inherit from parent). Optionally target specific workloads via selector.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("PeerAuthentication name"),
    spec: z.record(z.any()).describe("PeerAuthentication spec (selector, mtls.mode, portLevelMtls)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_SECURITY_API,
      kind: "PeerAuthentication",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", securityPath("peerauthentications", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_peerauthentication",
  "Delete a PeerAuthentication policy by name.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("PeerAuthentication name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("DELETE", securityPath("peerauthentications", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- AuthorizationPolicy ----------------------------------------------------
server.tool(
  "list_authorizationpolicies",
  "List all Istio AuthorizationPolicy resources in a namespace. AuthorizationPolicies control access to workloads based on source/destination identities, namespaces, IP blocks, HTTP methods, paths, and headers.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", securityPath("authorizationpolicies", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_authorizationpolicy",
  "Get a specific AuthorizationPolicy by name. Returns action (ALLOW, DENY, CUSTOM, AUDIT), rules (from, to, when conditions), and workload selector.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("AuthorizationPolicy name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", securityPath("authorizationpolicies", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_authorizationpolicy",
  "Create a new AuthorizationPolicy. Define access control: action (ALLOW, DENY, CUSTOM, AUDIT), rules with source (principals, namespaces, ipBlocks), destination (hosts, ports, methods, paths), and conditions. Target workloads via selector.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("AuthorizationPolicy name"),
    spec: z.record(z.any()).describe("AuthorizationPolicy spec (action, rules, selector)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_SECURITY_API,
      kind: "AuthorizationPolicy",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", securityPath("authorizationpolicies", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_authorizationpolicy",
  "Delete an AuthorizationPolicy by name.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("AuthorizationPolicy name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("DELETE", securityPath("authorizationpolicies", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// --- RequestAuthentication --------------------------------------------------
server.tool(
  "list_requestauthentications",
  "List all Istio RequestAuthentication resources in a namespace. RequestAuthentication defines JWT authentication requirements for requests reaching a workload — issuer, JWKS URI, audiences, and claim-to-header mapping.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", securityPath("requestauthentications", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_requestauthentication",
  "Get a specific RequestAuthentication by name. Returns JWT rules: issuer, jwksUri, audiences, fromHeaders, fromParams, outputPayloadToHeader, and outputClaimToHeaders.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("RequestAuthentication name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", securityPath("requestauthentications", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_requestauthentication",
  "Create a new RequestAuthentication. Configure JWT validation: jwtRules with issuer, jwksUri, audiences, fromHeaders, fromParams. When combined with AuthorizationPolicy, provides complete authn+authz for mesh workloads.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("RequestAuthentication name"),
    spec: z.record(z.any()).describe("RequestAuthentication spec (selector, jwtRules)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_SECURITY_API,
      kind: "RequestAuthentication",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", securityPath("requestauthentications", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ============================================================================
// TOOLS — Telemetry
// ============================================================================

server.tool(
  "list_telemetry",
  "List all Istio Telemetry resources in a namespace. Telemetry resources configure metrics, access logging, and distributed tracing for workloads in the mesh.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const data = await kubeRequest("GET", telemetryPath("telemetries", namespace));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_telemetry",
  "Get a specific Telemetry resource by name. Returns selector, tracing config (providers, randomSamplingPercentage), metrics config, and accessLogging config.",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("Telemetry resource name"),
  },
  async ({ namespace, name }) => {
    const data = await kubeRequest("GET", telemetryPath("telemetries", namespace, name));
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_telemetry",
  "Create a new Telemetry resource. Configure tracing (provider, sampling percentage, custom tags), metrics (overrides, tag overrides, reporting interval), and access logging (providers, filters).",
  {
    namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace"),
    name: z.string().describe("Telemetry resource name"),
    spec: z.record(z.any()).describe("Telemetry spec (selector, tracing, metrics, accessLogging)"),
  },
  async ({ namespace, name, spec }) => {
    const resource = {
      apiVersion: ISTIO_TELEMETRY_API,
      kind: "Telemetry",
      metadata: { name, namespace },
      spec,
    };
    const data = await kubeRequest("POST", telemetryPath("telemetries", namespace), resource);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ============================================================================
// TOOLS — WasmPlugin
// ============================================================================

server.tool(
  "list_wasmplugins",
  "List all Istio WasmPlugin resources in a namespace. WasmPlugins extend Envoy proxy with custom WebAssembly modules for request/response processing, enabling custom authentication, authorization, transformations, and observability logic.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const base = `/apis/extensions.istio.io/v1alpha1/namespaces/${namespace}/wasmplugins`;
    const data = await kubeRequest("GET", base);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ============================================================================
// TOOLS — Istio Control Plane (Sail Operator / IstioRevision)
// ============================================================================

server.tool(
  "list_istio_controlplanes",
  "List all Istio custom resources (Sail Operator CRD) in the cluster. The Istio CR is the primary resource for managing the Istio control plane lifecycle in OpenShift Service Mesh 3.x via the Sail Operator.",
  {},
  async () => {
    const path = "/apis/sailoperator.io/v1/istios";
    try {
      const data = await kubeRequest("GET", path);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (e: any) {
      const altPath = "/apis/operator.istio.io/v1alpha1/istiooperators";
      try {
        const data = await kubeRequest("GET", altPath);
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch {
        return { content: [{ type: "text", text: `Could not find Istio control plane CRDs. Tried sailoperator.io/v1 and operator.istio.io/v1alpha1. Error: ${e.message}` }] };
      }
    }
  }
);

server.tool(
  "list_istiorevisions",
  "List all IstioRevision resources in the cluster. IstioRevisions represent specific versions of the Istio control plane, enabling canary upgrades and revision-based namespace selection.",
  {},
  async () => {
    const path = "/apis/sailoperator.io/v1/istiorevisions";
    try {
      const data = await kubeRequest("GET", path);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (e: any) {
      return { content: [{ type: "text", text: `IstioRevision CRD not found. This requires the Sail Operator (OpenShift Service Mesh 3.x). Error: ${e.message}` }] };
    }
  }
);

server.tool(
  "list_istiocni",
  "List all IstioCNI resources in the cluster. IstioCNI configures the Istio CNI plugin, which handles pod network setup instead of the init container approach, required for OpenShift and environments with restricted pod security.",
  {},
  async () => {
    const path = "/apis/sailoperator.io/v1/istiocnis";
    try {
      const data = await kubeRequest("GET", path);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (e: any) {
      return { content: [{ type: "text", text: `IstioCNI CRD not found. This requires the Sail Operator (OpenShift Service Mesh 3.x). Error: ${e.message}` }] };
    }
  }
);

// ============================================================================
// TOOLS — Mesh Observability & Diagnostics
// ============================================================================

server.tool(
  "get_mesh_config",
  "Retrieve the Istio mesh configuration (MeshConfig) from the istio ConfigMap. Returns the global mesh settings including mTLS mode, proxy settings, tracing, access logging, outbound traffic policy, and more.",
  { namespace: z.string().default("istio-system").describe("Namespace where istiod is deployed") },
  async ({ namespace }) => {
    const path = `/api/v1/namespaces/${namespace}/configmaps/istio`;
    try {
      const data = await kubeRequest("GET", path);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (e: any) {
      return { content: [{ type: "text", text: `Could not retrieve mesh config: ${e.message}` }] };
    }
  }
);

server.tool(
  "list_istio_pods",
  "List pods related to the Istio control plane (istiod, ingress gateway, egress gateway, CNI) in the specified namespace. Useful for diagnosing control plane health.",
  { namespace: z.string().default("istio-system").describe("Namespace to check for Istio pods") },
  async ({ namespace }) => {
    const path = `/api/v1/namespaces/${namespace}/pods`;
    const data = await kubeRequest("GET", path);
    const pods = (data.items || []).map((p: any) => ({
      name: p.metadata.name,
      phase: p.status?.phase,
      ready: p.status?.containerStatuses?.map((c: any) => `${c.name}:${c.ready}`),
      restarts: p.status?.containerStatuses?.reduce((sum: number, c: any) => sum + (c.restartCount || 0), 0),
      node: p.spec?.nodeName,
    }));
    return { content: [{ type: "text", text: JSON.stringify(pods, null, 2) }] };
  }
);

server.tool(
  "check_sidecar_injection",
  "Check sidecar injection status for a namespace. Verifies the istio-injection label and lists pods with/without Istio sidecar proxies (istio-proxy container).",
  { namespace: z.string().describe("Namespace to check for sidecar injection") },
  async ({ namespace }) => {
    const nsData = await kubeRequest("GET", `/api/v1/namespaces/${namespace}`);
    const injectionLabel = nsData.metadata?.labels?.["istio-injection"] || "not set";
    const revLabel = nsData.metadata?.labels?.["istio.io/rev"] || "not set";

    const podsData = await kubeRequest("GET", `/api/v1/namespaces/${namespace}/pods`);
    const pods = (podsData.items || []).map((p: any) => {
      const containers = (p.spec?.containers || []).map((c: any) => c.name);
      const hasSidecar = containers.includes("istio-proxy");
      return {
        name: p.metadata.name,
        hasSidecar,
        containers,
      };
    });

    const result = {
      namespace,
      labels: { "istio-injection": injectionLabel, "istio.io/rev": revLabel },
      totalPods: pods.length,
      withSidecar: pods.filter((p: any) => p.hasSidecar).length,
      withoutSidecar: pods.filter((p: any) => !p.hasSidecar).length,
      pods,
    };

    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "list_all_istio_resources",
  "List a summary of all Istio resources across a namespace: VirtualServices, DestinationRules, Gateways, ServiceEntries, Sidecars, EnvoyFilters, PeerAuthentications, AuthorizationPolicies, RequestAuthentications, and Telemetry. Provides a quick mesh topology overview.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const resources = [
      { kind: "VirtualService", path: networkingPath("virtualservices", namespace) },
      { kind: "DestinationRule", path: networkingPath("destinationrules", namespace) },
      { kind: "Gateway", path: networkingPath("gateways", namespace) },
      { kind: "ServiceEntry", path: networkingPath("serviceentries", namespace) },
      { kind: "Sidecar", path: networkingPath("sidecars", namespace) },
      { kind: "EnvoyFilter", path: networkingPath("envoyfilters", namespace) },
      { kind: "PeerAuthentication", path: securityPath("peerauthentications", namespace) },
      { kind: "AuthorizationPolicy", path: securityPath("authorizationpolicies", namespace) },
      { kind: "RequestAuthentication", path: securityPath("requestauthentications", namespace) },
      { kind: "Telemetry", path: telemetryPath("telemetries", namespace) },
    ];

    const summary: Record<string, string[]> = {};

    for (const r of resources) {
      try {
        const data = await kubeRequest("GET", r.path);
        summary[r.kind] = (data.items || []).map((i: any) => i.metadata.name);
      } catch {
        summary[r.kind] = ["(error fetching)"];
      }
    }

    return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
  }
);

// ============================================================================
// TOOLS — Kubernetes Gateway API (Istio implementation)
// ============================================================================

server.tool(
  "list_k8s_gateways",
  "List Kubernetes Gateway API Gateway resources in a namespace. Istio implements the Kubernetes Gateway API (gateway.networking.k8s.io/v1) as an alternative to its classic networking API. The K8s Gateway API is the future standard for service mesh ingress.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const path = `/apis/gateway.networking.k8s.io/v1/namespaces/${namespace}/gateways`;
    try {
      const data = await kubeRequest("GET", path);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (e: any) {
      return { content: [{ type: "text", text: `Kubernetes Gateway API not available: ${e.message}` }] };
    }
  }
);

server.tool(
  "list_httproutes",
  "List HTTPRoute resources in a namespace. HTTPRoute is the Kubernetes Gateway API equivalent of Istio's VirtualService for HTTP traffic routing. Supports path-based routing, header matching, traffic splitting, and request/response manipulation.",
  { namespace: z.string().default(KUBE_NAMESPACE).describe("Kubernetes namespace") },
  async ({ namespace }) => {
    const path = `/apis/gateway.networking.k8s.io/v1/namespaces/${namespace}/httproutes`;
    try {
      const data = await kubeRequest("GET", path);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    } catch (e: any) {
      return { content: [{ type: "text", text: `Kubernetes Gateway API HTTPRoute not available: ${e.message}` }] };
    }
  }
);

// ============================================================================
// TOOLS — Documentation fetcher
// ============================================================================

const TRUSTED_DOMAINS = [
  "docs.redhat.com",
  "access.redhat.com",
  "redhat.com",
  "istio.io",
  "www.envoyproxy.io",
  "www.keycloak.org",
  "kiali.io",
  "opentelemetry.io",
  "github.com",
  "raw.githubusercontent.com",
];

server.tool(
  "fetch_official_docs",
  "Fetch content from an official Red Hat, Istio, Envoy, Kiali, or OpenTelemetry documentation URL. Only allows trusted domains for security. Use to retrieve up-to-date documentation pages, API references, or guide sections.",
  {
    url: z.string().url().describe("URL to fetch (must be from a trusted official domain)"),
  },
  async ({ url }) => {
    const parsedUrl = new URL(url);
    const isTrusted = TRUSTED_DOMAINS.some(
      (d) => parsedUrl.hostname === d || parsedUrl.hostname.endsWith(`.${d}`)
    );
    if (!isTrusted) {
      return {
        content: [
          {
            type: "text",
            text: `Rejected: ${parsedUrl.hostname} is not a trusted domain. Allowed: ${TRUSTED_DOMAINS.join(", ")}`,
          },
        ],
      };
    }

    try {
      const resp = await fetch(url, {
        headers: { Accept: "text/html, application/json, text/plain" },
      });
      if (!resp.ok) {
        return { content: [{ type: "text", text: `HTTP ${resp.status}: ${resp.statusText}` }] };
      }
      const text = await resp.text();
      const truncated = text.length > 50000 ? text.substring(0, 50000) + "\n\n... (truncated)" : text;
      return { content: [{ type: "text", text: truncated }] };
    } catch (e: any) {
      return { content: [{ type: "text", text: `Fetch error: ${e.message}` }] };
    }
  }
);

// ============================================================================
// RESOURCES — Auto-feeding documentation
// ============================================================================

const DOCS = {
  redhat: {
    title: "Red Hat OpenShift Service Mesh — Official Documentation & GitHub",
    url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/latest",
    documentation: [
      { name: "Product Home (latest)", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/latest" },
      { name: "Service Mesh 3.3 — About", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html/about/ossm-understanding-service-mesh" },
      { name: "Service Mesh 3.3 — Installing", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html-single/installing/index" },
      { name: "Service Mesh 3.3 — Gateways", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html/gateways/index" },
      { name: "Service Mesh 3.3 — Integration & Observability", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html/integration/index" },
      { name: "Service Mesh 3.3 — Updating", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html-single/updating/index" },
      { name: "Service Mesh 3.3 — Release Notes", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.3/html/release_notes/index" },
      { name: "Service Mesh 3.0 — Installing", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.0/html-single/installing/index" },
      { name: "Service Mesh 3.0 — Release Notes", url: "https://docs.redhat.com/en/documentation/red_hat_openshift_service_mesh/3.0/html-single/release_notes/release_notes" },
      { name: "OCP 4.19 — Service Mesh (embedded docs)", url: "https://docs.redhat.com/en/documentation/openshift_container_platform/4.19/html-single/service_mesh/" },
      { name: "Red Hat Product Page", url: "https://www.redhat.com/en/technologies/cloud-computing/openshift/service-mesh" },
    ],
    github_redhat: [
      { name: "openshift-service-mesh (org)", url: "https://github.com/openshift-service-mesh", description: "All official Red Hat OpenShift Service Mesh repositories" },
      { name: "sail-operator (Red Hat fork)", url: "https://github.com/openshift-service-mesh/sail-operator", description: "Sail Operator — manages Istio control plane lifecycle on OpenShift (Go, Apache 2.0)" },
      { name: "istio (Red Hat fork)", url: "https://github.com/openshift-service-mesh/istio", description: "Red Hat downstream fork of Istio with OpenShift-specific patches" },
      { name: "proxy (Red Hat fork)", url: "https://github.com/openshift-service-mesh/proxy", description: "Red Hat downstream fork of Envoy proxy with OpenShift patches" },
      { name: "federation", url: "https://github.com/openshift-service-mesh/federation", description: "Discovery service controller for Istio mesh federation across clusters" },
      { name: "Maistra Organization (legacy OSSM 2.x)", url: "https://github.com/maistra", description: "Legacy Red Hat Service Mesh 2.x project — Maistra distribution of Istio" },
      { name: "maistra/istio (legacy)", url: "https://github.com/maistra/istio", description: "Maistra fork of Istio for OSSM 2.x (branch maistra-2.6)" },
      { name: "maistra/istio-operator (legacy)", url: "https://github.com/maistra/istio-operator", description: "Maistra operator for OSSM 2.x — ServiceMeshControlPlane, ServiceMeshMemberRoll CRDs" },
    ],
    note: "OpenShift Service Mesh 3.x uses the Sail Operator (upstream istio-ecosystem/sail-operator). OSSM 2.x used Maistra. Red Hat applies hardening, long-term support, CVE patches, and FIPS/CC certification.",
  },
  upstream: {
    title: "Istio & Envoy — Upstream Community Documentation & GitHub",
    url: "https://istio.io/latest/docs/",
    documentation: [
      { name: "Istio Documentation Home", url: "https://istio.io/latest/docs/" },
      { name: "Istio Concepts — Traffic Management", url: "https://istio.io/latest/docs/concepts/traffic-management/" },
      { name: "Istio Concepts — Security", url: "https://istio.io/latest/docs/concepts/security/" },
      { name: "Istio Concepts — Observability", url: "https://istio.io/latest/docs/concepts/observability/" },
      { name: "Istio Reference — Networking API (VirtualService, DestinationRule, Gateway, etc.)", url: "https://istio.io/latest/docs/reference/config/networking/" },
      { name: "Istio Reference — Security API (AuthorizationPolicy, PeerAuthentication, etc.)", url: "https://istio.io/latest/docs/reference/config/security/" },
      { name: "Istio Reference — Telemetry API", url: "https://istio.io/latest/docs/reference/config/telemetry/" },
      { name: "Istio Reference — istioctl Commands", url: "https://istio.io/latest/docs/reference/commands/istioctl/" },
      { name: "Istio Setup — Install Guides", url: "https://istio.io/latest/docs/setup/" },
      { name: "Istio Tasks — Traffic Management", url: "https://istio.io/latest/docs/tasks/traffic-management/" },
      { name: "Istio Tasks — Security", url: "https://istio.io/latest/docs/tasks/security/" },
      { name: "Istio Tasks — Observability", url: "https://istio.io/latest/docs/tasks/observability/" },
      { name: "Istio Blog — v1 APIs (stable)", url: "https://istio.io/v1.26/blog/2024/v1-apis/" },
      { name: "Envoy Proxy Documentation", url: "https://www.envoyproxy.io/docs/envoy/latest/" },
      { name: "Envoy — Listener/Filter Reference", url: "https://www.envoyproxy.io/docs/envoy/latest/configuration/listeners/listeners" },
      { name: "Kiali Documentation", url: "https://kiali.io/docs/" },
      { name: "Kiali — Features Overview", url: "https://kiali.io/docs/features/" },
    ],
    github_upstream: [
      { name: "istio/istio", url: "https://github.com/istio/istio", description: "Core Istio service mesh platform — Go, 38k+ stars, Apache 2.0. Includes istiod, pilot, operator, istioctl." },
      { name: "istio/api", url: "https://github.com/istio/api", description: "Istio API definitions (protobuf): VirtualService, DestinationRule, Gateway, AuthorizationPolicy, etc." },
      { name: "istio/proxy", url: "https://github.com/istio/proxy", description: "Istio sidecar/waypoint proxy built on Envoy — C++, 887 stars." },
      { name: "istio/ztunnel", url: "https://github.com/istio/ztunnel", description: "Zero-trust tunnel for Istio ambient mesh — Rust, 450 stars." },
      { name: "istio/istio.io", url: "https://github.com/istio/istio.io", description: "Source for istio.io documentation website." },
      { name: "istio/community", url: "https://github.com/istio/community", description: "Istio governance, working groups, and community material." },
      { name: "istio-ecosystem/sail-operator", url: "https://github.com/istio-ecosystem/sail-operator", description: "Upstream Sail Operator — manages Istio lifecycle on Kubernetes (basis for OSSM 3.x). 93 stars." },
      { name: "envoyproxy/envoy", url: "https://github.com/envoyproxy/envoy", description: "Envoy proxy — cloud-native high-performance edge/middle/service proxy. C++, 27k+ stars, CNCF graduated." },
      { name: "envoyproxy/go-control-plane", url: "https://github.com/envoyproxy/go-control-plane", description: "Go implementation of Envoy xDS (discovery service) APIs." },
      { name: "envoyproxy/gateway", url: "https://github.com/envoyproxy/gateway", description: "Envoy Gateway — manages Envoy as Kubernetes-based application gateway." },
      { name: "kiali/kiali", url: "https://github.com/kiali/kiali", description: "Kiali — observability console for Istio service mesh. Go, 3.6k stars, Apache 2.0." },
      { name: "kiali/kiali-operator", url: "https://github.com/kiali/kiali-operator", description: "Kiali Operator for Kubernetes/OpenShift deployment." },
      { name: "jaegertracing/jaeger", url: "https://github.com/jaegertracing/jaeger", description: "Jaeger distributed tracing — Go, 21k+ stars, CNCF graduated." },
      { name: "open-telemetry/opentelemetry-collector", url: "https://github.com/open-telemetry/opentelemetry-collector", description: "OpenTelemetry Collector — vendor-agnostic telemetry pipeline. Go, CNCF." },
    ],
  },
  apiReference: {
    title: "Istio API Reference — CRDs & Resources",
    url: "https://istio.io/latest/docs/reference/config/",
    networking: [
      { resource: "VirtualService", shortName: "vs", apiGroup: "networking.istio.io/v1", description: "Route rules controlling request routing to services. Supports HTTP/TCP/TLS routes, match conditions, retries, timeouts, fault injection, traffic mirroring, CORS, header manipulation, and traffic splitting.", reference: "https://istio.io/latest/docs/reference/config/networking/virtual-service/" },
      { resource: "DestinationRule", shortName: "dr", apiGroup: "networking.istio.io/v1", description: "Policies applied after routing: load balancing (ROUND_ROBIN, LEAST_REQUEST, RANDOM), connection pool limits, outlier detection (circuit breaking), TLS settings, and subset definitions for version-based routing.", reference: "https://istio.io/latest/docs/reference/config/networking/destination-rule/" },
      { resource: "Gateway", shortName: "gw", apiGroup: "networking.istio.io/v1", description: "Load balancer at mesh edge for incoming/outgoing connections. Configures ports, protocols, TLS termination (SIMPLE, MUTUAL, PASSTHROUGH, AUTO_PASSTHROUGH, ISTIO_MUTUAL), and host matching.", reference: "https://istio.io/latest/docs/reference/config/networking/gateway/" },
      { resource: "ServiceEntry", shortName: "se", apiGroup: "networking.istio.io/v1", description: "Adds external services to Istio's internal registry. Supports MESH_EXTERNAL/MESH_INTERNAL location, NONE/STATIC/DNS/DNS_ROUND_ROBIN resolution, endpoint definitions, and workload selectors.", reference: "https://istio.io/latest/docs/reference/config/networking/service-entry/" },
      { resource: "Sidecar", shortName: "sc", apiGroup: "networking.istio.io/v1", description: "Configures Envoy proxy scope: ingress/egress listeners, imported/exported services. Controls which services a workload can reach and which ports are exposed.", reference: "https://istio.io/latest/docs/reference/config/networking/sidecar/" },
      { resource: "EnvoyFilter", shortName: "ef", apiGroup: "networking.istio.io/v1alpha3", description: "Advanced: custom patches to Envoy proxy config. Use with caution. Supports CLUSTER, LISTENER, ROUTE_CONFIGURATION, HTTP_FILTER, NETWORK_FILTER targets with ADD/REMOVE/MERGE/REPLACE operations.", reference: "https://istio.io/latest/docs/reference/config/networking/envoy-filter/" },
      { resource: "WorkloadEntry", shortName: "we", apiGroup: "networking.istio.io/v1", description: "Describes a non-Kubernetes workload (VM, bare metal) that should be part of the mesh.", reference: "https://istio.io/latest/docs/reference/config/networking/workload-entry/" },
      { resource: "WorkloadGroup", shortName: "wg", apiGroup: "networking.istio.io/v1", description: "Template for bootstrap and metadata of a collection of workload instances.", reference: "https://istio.io/latest/docs/reference/config/networking/workload-group/" },
    ],
    security: [
      { resource: "PeerAuthentication", shortName: "pa", apiGroup: "security.istio.io/v1", description: "Defines mutual TLS policy: STRICT (require mTLS), PERMISSIVE (allow both), DISABLE, UNSET (inherit). Applies mesh-wide, namespace-wide, or per-workload via selector. Supports port-level overrides.", reference: "https://istio.io/latest/docs/reference/config/security/peer_authentication/" },
      { resource: "AuthorizationPolicy", shortName: "ap", apiGroup: "security.istio.io/v1", description: "Access control: ALLOW/DENY/CUSTOM/AUDIT actions. Rules match source (principals, namespaces, IP blocks), destination (hosts, ports, methods, paths), and conditions (header values, JWT claims).", reference: "https://istio.io/latest/docs/reference/config/security/authorization-policy/" },
      { resource: "RequestAuthentication", shortName: "ra", apiGroup: "security.istio.io/v1", description: "JWT authentication: issuer, jwksUri, audiences, fromHeaders, fromParams, outputClaimToHeaders. Validates JWT tokens on incoming requests.", reference: "https://istio.io/latest/docs/reference/config/security/request_authentication/" },
    ],
    telemetry: [
      { resource: "Telemetry", shortName: "telemetry", apiGroup: "telemetry.istio.io/v1", description: "Configures metrics, tracing (provider, sampling), and access logging per workload or namespace.", reference: "https://istio.io/latest/docs/reference/config/telemetry/" },
    ],
    extensions: [
      { resource: "WasmPlugin", shortName: "-", apiGroup: "extensions.istio.io/v1alpha1", description: "Extends Envoy with custom WebAssembly modules for request/response processing.", reference: "https://istio.io/latest/docs/reference/config/proxy_extensions/wasm-plugin/" },
    ],
    gatewayAPI: [
      { resource: "Gateway (K8s)", shortName: "gtw", apiGroup: "gateway.networking.k8s.io/v1", description: "Kubernetes Gateway API — portable, standard ingress configuration. Istio is a conformant Gateway API implementation.", reference: "https://gateway-api.sigs.k8s.io/" },
      { resource: "HTTPRoute", shortName: "-", apiGroup: "gateway.networking.k8s.io/v1", description: "K8s Gateway API route for HTTP traffic. Replaces VirtualService for standard-compliant routing.", reference: "https://gateway-api.sigs.k8s.io/api-types/httproute/" },
      { resource: "GRPCRoute", shortName: "-", apiGroup: "gateway.networking.k8s.io/v1", description: "K8s Gateway API route for gRPC traffic.", reference: "https://gateway-api.sigs.k8s.io/api-types/grpcroute/" },
      { resource: "TCPRoute", shortName: "-", apiGroup: "gateway.networking.k8s.io/v1alpha2", description: "K8s Gateway API route for TCP traffic.", reference: "https://gateway-api.sigs.k8s.io/api-types/tcproute/" },
    ],
  },
};

// --- Resource: Official Red Hat Docs ---
server.registerResource(
  "official-redhat-docs",
  "docs://servicemesh/redhat",
  {
    title: DOCS.redhat.title,
    description:
      "Official Red Hat OpenShift Service Mesh documentation (OSSM 3.x and 2.x). " +
      "Includes installation, gateways, observability, updating, release notes for OSSM 3.0/3.3, " +
      "OCP embedded docs, plus all official Red Hat GitHub repos (Sail Operator, Istio/Proxy forks, Federation, Maistra legacy).",
    mimeType: "application/json",
  },
  async (uri) => ({
    contents: [{ uri: uri.href, text: JSON.stringify(DOCS.redhat, null, 2) }],
  })
);

// --- Resource: Official Upstream Docs ---
server.registerResource(
  "official-upstream-docs",
  "docs://servicemesh/upstream",
  {
    title: DOCS.upstream.title,
    description:
      "Upstream Istio, Envoy, Kiali, Jaeger, and OpenTelemetry community documentation and GitHub repositories. " +
      "Concepts, API reference (networking, security, telemetry), istioctl commands, task guides, " +
      "plus all upstream GitHub repos (istio/istio, istio/api, istio/proxy, istio/ztunnel, envoyproxy/envoy, kiali/kiali, jaeger, OTel Collector, Sail Operator).",
    mimeType: "application/json",
  },
  async (uri) => ({
    contents: [{ uri: uri.href, text: JSON.stringify(DOCS.upstream, null, 2) }],
  })
);

// --- Resource: API Reference ---
server.registerResource(
  "api-reference",
  "docs://servicemesh/api-reference",
  {
    title: DOCS.apiReference.title,
    description:
      "Complete Istio CRD/API reference: all networking resources (VirtualService, DestinationRule, Gateway, ServiceEntry, Sidecar, EnvoyFilter, WorkloadEntry, WorkloadGroup), " +
      "security resources (PeerAuthentication, AuthorizationPolicy, RequestAuthentication), " +
      "telemetry (Telemetry), extensions (WasmPlugin), and Kubernetes Gateway API resources (Gateway, HTTPRoute, GRPCRoute, TCPRoute). " +
      "Each resource includes apiGroup, shortName, description, and official reference link.",
    mimeType: "application/json",
  },
  async (uri) => ({
    contents: [{ uri: uri.href, text: JSON.stringify(DOCS.apiReference, null, 2) }],
  })
);

// ============================================================================
// Start server
// ============================================================================
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Service Mesh MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
