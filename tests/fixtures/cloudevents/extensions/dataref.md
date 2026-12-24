# Dataref (Claim Check Pattern)

As defined by the term [Data](../spec.md#data), CloudEvents MAY include
domain-specific information about the occurrence. When present, this information
will be encapsulated within `data`.
The `dataref` attribute MAY be used to reference another location where this
information is stored. The information, whether accessed via `data` or `dataref`
MUST be identical.

## Notational Conventions

As with the main [CloudEvents specification](../spec.md), the key words "MUST",
"MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT",
"RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as
described in [RFC 2119](https://tools.ietf.org/html/rfc2119).

However, the scope of these key words is limited to when this extension is
used. For example, an attribute being marked as "REQUIRED" does not mean
it needs to be in all CloudEvents, rather it needs to be included only when
this extension is being used.

## Attributes

### dataref

- Type: `URI-reference`
- Description: A reference to a location where the event payload is stored. The
  location MAY not be accessible without further information (e.g. a pre-shared
  secret).

  Known as the "Claim Check Pattern", this attribute MAY be used for a variety
  of purposes, including:

  - If the [Data](../spec.md#data) is too large to be included in the
    message, the `data` is not present, and the consumer can retrieve it using
    this attribute.
  - If the consumer wants to verify that the [Data](../spec.md#data)
    has not been tampered with, it can retrieve it from a trusted source using
	this attribute.
  - If the [Data](../spec.md#data) MUST only be viewed by trusted
    consumers (e.g. personally identifiable information), only a trusted
	consumer can retrieve it using this attribute and a pre-shared secret.

  If this attribute is used, the information SHOULD be accessible long enough
  for all consumers to retrieve it, but MAY not be stored for an extended period
  of time.

- Constraints:
  - REQUIRED

# Examples

The following example shows a CloudEvent in which the event producer has included
both `data` and `dataref` (serialized as JSON):

```JSON
{
    "specversion" : "1.0",
    "type" : "com.github.pull_request.opened",
    "source" : "https://github.com/cloudevents/spec/pull/123",
    "id" : "A234-1234-1234",
    "datacontenttype" : "text/xml",
    "data" : "<much wow=\"xml\"/>",
    "dataref" : "https://github.com/cloudevents/spec/pull/123/events/A234-1234-1234.xml"
}
```
