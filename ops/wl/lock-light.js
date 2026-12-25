(function(){
  function lock(){
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "light";
    var b = document.querySelector('button[aria-label="Toggle theme"], button[title*="theme" i], button[aria-label*="主题"]');
    if (b) b.style.display = "none";
  }
  lock(); setTimeout(lock,500); setTimeout(lock,1500); setTimeout(lock,3000);
  new MutationObserver(function(){
    if (document.documentElement.classList.contains("dark")) {
      document.documentElement.classList.remove("dark");
    }
  }).observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
})();
