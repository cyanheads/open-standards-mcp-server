<!--- Hugo front matter used to generate the website version of this page:
linkTitle: Data Model
weight: 2
--->

# Traces Data Model

**Status**: [Release Candidate](../document-status.md)

<details>
<summary>Table of Contents</summary>

<!-- START DOCTOC -->

- [Overview](#overview)
- [Operations => Spans => Traces](#operations--spans--traces)
- [Span](#span)
  * [Field: `TraceId`](#field-traceid)
  * [Field: `SpanId`](#field-spanid)
  * [Field: `TraceFlags`](#field-traceflags)
  * [Field: `TraceState`](#field-tracestate)
  * [Field: `ParentSpanId`](#field-parentspanid)
  * [Field: `IsParentRemote`](#field-isparentremote)
  * [Field: `Name`](#field-name)
  * [Field: `Kind`](#field-kind)
  * [Field: `Type`](#field-type)
  * [Field: `StartTimestamp`](#field-starttimestamp)
  * [Field: `EndTimestamp`](#field-endtimestamp)
  * [Field: `Attributes`](#field-attributes)
  * [Field: `Events`](#field-events)
  * [Field: `Links`](#field-links)
  * [Field: `Status`](#field-status)
  * [Dropped Attribute Counts](#dropped-attribute-counts)
  * [Field: `Resource`](#field-resource)
  * [Field: `InstrumentationScope`](#field-instrumentationscope)
- [Trace](#trace)
  * [Forming a trace from spans](#forming-a-trace-from-spans)
  * [Root span](#root-span)
  * [Causal and temporal relationships](#causal-and-temporal-relationships)
  * [Partial and incomplete traces](#partial-and-incomplete-traces)
- [Relationships between spans](#relationships-between-spans)
  * [Parent-child relationship](#parent-child-relationship)
  * [Links](#links)
- [Context propagation](#context-propagation)
  * [In-process propagation](#in-process-propagation)
  * [Propagation across process boundaries](#propagation-across-process-boundaries)
  * [Propagation example](#propagation-example)
  * [Trace boundaries](#trace-boundaries)
- [Transporting and reconstructing traces](#transporting-and-reconstructing-traces)
- [References](#references)

<!-- END DOCTOC -->

</details>

## Overview

A distributed trace describes the path of a logical operation through a
distributed system. The operation can cross execution units, processes,
services, and network boundaries. A trace is represented by a collection of
`Span`s.

A `Span` represents one operation in that path. It records the operation's
identity, parent, timing, and descriptive data. Spans from the same trace share
a `TraceId`; each span has its own `SpanId`. The parent-child relationships
recorded on the spans describe causality and allow the collection to be
assembled into a trace, while Links allow additional types of span relationships.

The trace data model described in this document is logical. It is independent
of the API used to create spans, the protocol used to transport them, and the
storage model used by a tracing backend. The [Tracing API](api.md) is
authoritative for creating and updating spans. The [Tracing SDK](sdk.md)
defines sampling, processing, and exporting. [OTLP trace
data][otlp-trace-data] defines the protocol representation.

## Operations => Spans => Traces

Instrumentation represents an operation performed by an application or library
with a `Span`. When the operation starts, the instrumentation uses the
[Tracing API](api.md) to create the span. It updates the span as the operation
