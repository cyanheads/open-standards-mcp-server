# CloudEvents SQL Expression Language - Version 1.0.0

## Abstract

The goal of this specification is to define a SQL-like expression language
which can be used to express predicates on CloudEvent instances.

## Table of Contents

1. [Introduction](#1-introduction)

- 1.1. [Conformance](#11-conformance)
- 1.2. [Relation to Subscriptions API](#12-relation-to-the-subscriptions-api)

5. [Examples](#5-examples)
6. [References](#6-references)

## 1. Introduction

### 1.1. Conformance

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD",
"SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be
interpreted as described in [RFC2119][rfc2119].

## 2. Language syntax

## 3. Language semantics

### 3.1. Type system

The type system contains 3 _primitive_ types:

- _String_: Sequence of Unicode characters.
- _Integer_: A whole number in the range -2,147,483,648 to +2,147,483,647
  inclusive. This is the range of a signed, 32-bit, twos-complement encoding.
- _Boolean_: A boolean value of "true" or "false".

For each of the 3 _primitive_ types there is an associated zero value, which
can be thought of as the "default" value for that type:

| Type      | Zero Value |
| --------- | ---------- |
| _String_  | `""`       |
| _Integer_ | `0`        |
| _Boolean_ | `false`    |

The types _URI_, _URI Reference_, and _Timestamp_ ([defined in the CloudEvents
specification][ce-type-system]) are represented as _String_.

The type system also includes _Set_, which is an unordered collection of
_Strings_ of arbitrary length. This type can be used in the `IN` operator.

#### 3.4.5. In operator

| Definition                                              | Semantics                                                                  |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| `x IN (y1, y2, ...): Any x Any^n -> Boolean`, n > 0     | Returns `true` if `x` is equal to an element in the _Set_ of `yN` elements |
| `x NOT IN (y1, y2, ...): Any x Any^n -> Boolean`, n > 0 | Same as `NOT (x IN set)`                                                   |

The matching is done using the same semantics of the equal `=` operator, but
using `x` type as the target type for the implicit type casting.

## 4. Implementation suggestions

This section is meant to provide some suggestions while implementing and
adopting the CloudEvents Expression Language. It's non-normative, hence none of
the below text is mandatory.

### 4.1. Error handling

Because CESQL expressions are total, they always define a return value,
included in the [type system](#31-type-system), even after an error occurs.

When evaluating an expression, the evaluator can operate in two _modes_, in
relation to error handling:

- Fail fast mode: When an error is triggered, the evaluation is interrupted and
  returns the error, with the zero value for the return type of the expression.
- Complete evaluation mode: When an error is triggered, the evaluation is
  continued, and the evaluation of the expression returns both the result and
  the error(s).

Choosing which evaluation mode to adopt and implement depends on the use case.

## 5. Examples

## 6. References

- [RFC2119][rfc2119] Key words for use in RFCs to Indicate Requirement Levels

[rfc2119]: https://tools.ietf.org/html/rfc2119
[total-programming-language-wiki]: https://en.wikipedia.org/wiki/Total_functional_programming
[referential-transparency-wiki]: https://en.wikipedia.org/wiki/Referential_transparency
[ce-attribute-naming-convention]: ../cloudevents/spec.md#naming-conventions
[ce-type-system]: ../cloudevents/spec.md#type-system
[ce-id-attribute]: ../cloudevents/spec.md#id
[subscriptions-filter-dialect]: ../subscriptions/spec.md#3241-filter-dialects
[ebnf-xml-spec]: https://www.w3.org/TR/REC-xml/#sec-notation
[modulo-operation-wiki]: https://en.wikipedia.org/wiki/Modulo_operation
[iso-9075]: https://en.wikipedia.org/wiki/ISO/IEC_9075

