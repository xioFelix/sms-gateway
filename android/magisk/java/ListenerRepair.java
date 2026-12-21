// Called only when user 0 has already granted the listener and binding is absent.
public final class ListenerRepair {
    public static void main(String[] args) throws Exception {
        Class<?> component = Class.forName("android.content.ComponentName");
        Object name = component.getConstructor(String.class, String.class).newInstance(
            "cn.ppps.forwarder", "cn.ppps.forwarder.service.NotificationService");
        java.lang.reflect.Method rebind = Class.forName("android.service.notification.NotificationListenerService")
            .getMethod("requestRebind", component);
        if (args.length == 1 && args[0].equals("rebind")) rebind.invoke(null, name);
        else System.out.println("requestRebind available");
    }
}
