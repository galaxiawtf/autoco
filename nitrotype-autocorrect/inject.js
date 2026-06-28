// inject.js — Runs in MAIN world, replaces key handler
(function() {
  if (window.__NT_HANDLER_INJECTED) return { injected: true };

  function getAppNode() {
    if (window.__NT_APP_NODE) return window.__NT_APP_NODE;
    var container = document.querySelector("div.dash-copyContainer");
    if (!container) return null;
    try {
      var fiberKey = Object.keys(container).find(function(k) {
        return k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$");
      });
      if (fiberKey) {
        var fiber = container[fiberKey];
        while (fiber) {
          if (fiber.stateNode && fiber.stateNode.props && fiber.stateNode.props.lessonContent) {
            window.__NT_APP_NODE = fiber.stateNode;
            return fiber.stateNode;
          }
          fiber = fiber.return;
        }
      }
    } catch(e) {}
    try {
      var vals = Object.values(container);
      if (vals[1] && vals[1].children && vals[1].children._owner) {
        var node = vals[1].children._owner.stateNode;
        if (node && node.props && node.props.lessonContent) {
          window.__NT_APP_NODE = node;
          return node;
        }
      }
    } catch(e) {}
    return null;
  }

  var app = getAppNode();
  if (!app || !app.props || !app.props.lessonContent) {
    return { injected: false, error: "appNode not ready" };
  }

  window.__NT_HANDLER_INJECTED = true;
  var lesson = app.props.lessonContent;
  var original = app.input.keyHandler;

  app.input.keyHandler = function(eventType, keyEvent) {
    if (eventType === "character") {
      var correctChar = lesson[app.typedIndex];
      if (!correctChar) return original(eventType, keyEvent);
      if (keyEvent.key === correctChar) {
        return original(eventType, keyEvent);
      }
      app.handleKeyPress("character", new KeyboardEvent("keypress", { key: correctChar }));
      return;
    }
    return original(eventType, keyEvent);
  };

  return { injected: true, length: lesson.length };
})();
