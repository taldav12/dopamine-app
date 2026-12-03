package io.github.taldav12.dopamine;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** 2×2 widget: album cover with play/pause. */
public class SmallWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) WidgetUpdater.updateSmall(context, manager, id);
    }
}
