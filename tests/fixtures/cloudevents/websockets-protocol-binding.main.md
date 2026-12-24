# WebSockets Protocol Binding for CloudEvents - Version 1.0.3-wip

## Abstract

The WebSockets Protocol Binding for CloudEvents defines how to establish and use
full-duplex CloudEvents streams using [WebSockets][rfc6455].

## 1. Introduction

[CloudEvents][ce] is a standardized and protocol-agnostic definition of the
structure and metadata description of events. This specification defines how the
elements defined in the CloudEvents specification are to be used in
[WebSockets][rfc6455], in order to establish and use a full-duplex CloudEvents
stream.

### 1.1. Conformance

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD",
"SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be
interpreted as described in [RFC2119][rfc2119].

### 1.5. CloudEvents Subprotocols

This specification maps a WebSocket subprotocol to each defined event format in
the CloudEvents specification, following the guidelines discussed in the
[RFC6455][rfc6455-section-1-9]. For each subprotocol, senders MUST use the
specified WebSocket frame type:

| Subprotocol        | Event format                     | Frame Type |
| ------------------ | -------------------------------- | ---------- |
| `cloudevents.json` | [JSON event format][json-format] | Text       |
| `cloudevents.avro` | [AVRO event format][avro-format] | Binary     |
| `cloudevents.proto` | [Protobuf event format][proto-format] | Binary |

All implementations of this specification MUST support the [JSON event
format][json-format]. This specification does not support the [JSON batch
format][json-batch-format].

## 2. Use of CloudEvents Attributes

This specification does not further define any of the [CloudEvents][ce] event
attributes.

## 3. WebSocket Message Mapping

Because the content mode is always _structured_, a WebSocket message just
contains a CloudEvent serialized using the agreed event format.

### 3.1 Event Data Encoding

The chosen [event format][ce-event-format] defines how all attributes, including
the payload, are represented.

The event metadata and data MUST be rendered in accordance with the event
format specification and the resulting data becomes the payload.

## 4. References

- [RFC2119][rfc2119] Key words for use in RFCs to Indicate Requirement Levels
- [RFC6455][rfc6455] The WebSocket Protocol

[ce]: ../spec.md
[ce-message]: ../spec.md#message
[ce-event-format]: ../spec.md#event-format
[json-format]: ../formats/json-format.md
[json-batch-format]: ../formats/json-format.md#4-json-batch-format
[avro-format]: ../formats/avro-format.md
[proto-format]: ../formats/protobuf-format.md
[rfc2119]: https://tools.ietf.org/html/rfc2119
[rfc6455]: https://tools.ietf.org/html/rfc6455
[rfc6455-section-1-3]: https://tools.ietf.org/html/rfc6455#section-1.3
[rfc6455-section-4]: https://tools.ietf.org/html/rfc6455#section-4
[rfc6455-section-1-9]: https://tools.ietf.org/html/rfc6455#section-1.9
[rfc7230-section-5-1]: https://datatracker.ietf.org/doc/html/rfc7230#section-5.1
[rfc6455-section-5-1]: https://datatracker.ietf.org/doc/html/rfc6455#section-5.1
