// detect.js — Runs in MAIN world, returns race text
(function() {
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
  if (!app || !app.props || !app.props.lessonContent) return { found: false };
  return { found: true, text: app.props.lessonContent, typed: typeof app.typedIndex === "number" ? app.typedIndex : 0 };
})();
