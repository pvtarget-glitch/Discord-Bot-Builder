import { createApp } from "vue";
import { createPinia } from "pinia";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import Setup from "./SetupWizardView.vue";
import Home from "./Home.vue";
import Workspace from "./Workspace.vue";
import Editor from "./Editor.vue";
import "./assets/theme.css";
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/setup", component: Setup },
    { path: "/", component: Home },
    {
      path: "/guild/:gid/learn/:lesson(hello|branch|tickets)?",
      component: () => import("./Learning.vue"),
    },
    { path: "/guild/:gid/practice/:exercise(hello|branch)", component: Editor },
    { path: "/guild/:gid/flows/:fid", component: Editor },
    {
      path: "/guild/:gid/:section(overview|flows|templates|variables|logs)",
      component: Workspace,
    },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});
createApp(App).use(createPinia()).use(router).mount("#app");
