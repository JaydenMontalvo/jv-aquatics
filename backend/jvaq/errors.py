"""Errors raised by the services layer.

Services know nothing about HTTP. The API layer maps these to status codes:
NotFound 404, Invalid 400, Conflict 409.
"""


class AppError(Exception):
    """Base class for errors with a message that is safe to show to the user."""


class NotFound(AppError):
    """The thing asked for does not exist."""


class Invalid(AppError):
    """The input is wrong, or the action is not allowed in the current state."""


class Conflict(AppError):
    """The action clashes with existing data, such as a duplicate name."""
