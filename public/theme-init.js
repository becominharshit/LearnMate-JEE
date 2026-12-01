try {
  if (localStorage.getItem('learnmate_theme') === 'dark') {
    document.documentElement.classList.add('dark');
  }
} catch (e) {}
