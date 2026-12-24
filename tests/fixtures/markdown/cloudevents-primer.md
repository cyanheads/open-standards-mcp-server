# CloudEvents Primer - Version 1.0.2

<!-- no verify-specs -->

## Abstract

This non-normative document provides an overview of the CloudEvents
specification. It is meant to complement the CloudEvent specification to provide
additional background and insight into the history and design decisions made
during the development of the specification. This allows the specification
itself to focus on the normative technical details.

## Table of Contents

- [History](#history)
- [CloudEvents Concepts](#cloudevents-concepts)
## History

The [CNCF Serverless Working group](https://github.com/cncf/wg-serverless) was
originally created by the CNCF's
[Technical Oversight Committee](https://github.com/cncf/toc) to investigate
### Eventing

Events are commonly used in server-side code to connect disparate systems where
the change of state in one system causes code to execute in another. For
example, a source may generate an event when it receives an external signal
(e.g. HTTP or RPC) or observes a changing value (e.g. an IoT sensor or period of
inactivity).
